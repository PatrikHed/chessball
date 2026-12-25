import { Command, Component, Head, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Random, Schema } from "effect"
import {
  abilityNames,
  applyUpgrade,
  CAREER_ROUNDS,
  Career,
  careerLevel,
  eligibleTargets,
  matchSeed,
  newCareer,
  Upgrade,
  upgradeNeedsTarget,
  upgradeOptions,
  upgradeText,
  upgradeTitle
} from "./domain/Career.ts"
import {
  emptyLedger,
  Ledger,
  recordRun,
  type RunRecord
} from "./domain/Ledger.ts"
import {
  careerManager,
  type Manager,
  ManagerId,
  managerFor,
  managerOf,
  managers,
  rivalExtras,
  rivalSetup
} from "./domain/Managers.ts"
import { minutesPerTurn, Pace } from "./domain/Match.ts"
import { Kind, lineUp, otherKindsOf, Piece } from "./domain/Piece.ts"
import { recordRivalry, rivalrySummary } from "./domain/Rivalry.ts"
import {
  addTallies,
  leadersIn,
  type Tally,
  Tallies
} from "./domain/Scorebook.ts"
import {
  applyTalk,
  chosenOption,
  effectIsCost,
  effectText,
  matchOrders,
  matchSubstitution,
  talkFor,
  type Talk,
  type TalkOption
} from "./domain/Talk.ts"
import { Game } from "./game/Game.ts"
import { Opponent } from "./game/GameDef.ts"
import {
  createRoom,
  forgetSeat,
  joinRoom,
  matchInAddress,
  RoomProblem,
  savedSeat
} from "./online/seats.ts"
import { isRoomCode, Seat, TURN_SECONDS } from "./online/Protocol.ts"
import { Glyph, UpgradeIcon } from "./game/views/Icons.ts"
import {
  RivalCrest,
  rivalDossier,
  RivalTraits
} from "./game/views/Rivalry.ts"
import { Figure } from "./game/views/Token.ts"

const Mode = Schema.Literals(["Quick", "Career"])
type Mode = typeof Mode.Type

const Draft = Schema.Struct({
  options: Schema.Array(Upgrade),
  chosen: Schema.NullOr(Upgrade),
  applied: Schema.NullOr(Schema.String)
})
type Draft = typeof Draft.Type

const Outcome = Schema.Struct({
  won: Schema.Boolean,
  cleared: Schema.Number,
  seed: Schema.Number,
  squad: Schema.Array(Piece),
  tallies: Tallies
})
type Outcome = typeof Outcome.Type

export const AppMessage = UiSchema.TaggedEnum({
  PickedMode: { mode: Mode },
  PickedOpponent: { opponent: Opponent },
  PickedManager: { manager: ManagerId },
  PickedPace: { pace: Pace },
  PickedPresentation: { broadcast: Schema.Boolean },
  ClickedKickOff: {},
  ClickedStartCareer: {},
  ClickedContinueCareer: {},
  CompletedDrawSeed: { seed: Schema.Number, forCareer: Schema.Boolean },
  ClickedTalk: { option: Schema.String },
  ClickedKickOffMatch: {},
  ClickedUpgrade: { upgrade: Upgrade },
  ClickedReroll: {},
  ClickedCancelUpgrade: {},
  ClickedPiece: { id: Schema.String },
  ClickedNextMatch: {},
  ClickedAbandonCareer: {},
  ClickedBackToSetup: {},
  CareerFinished: { won: Schema.Boolean, tallies: Tallies },
  RivalrySettled: {
    manager: ManagerId,
    won: Schema.Boolean,
    goalsFor: Schema.Number,
    goalsAgainst: Schema.Number
  },
  LeftGame: {},
  ToggledSound: {},
  ClickedJoin: {},
  ClickedDeclineInvite: {},
  SucceededTakeSeat: { seat: Seat },
  FailedTakeSeat: { problem: RoomProblem }
})

/** Every match gets its own dice. */
export const DrawSeed = Command.make(
  "DrawSeed",
  { args: { forCareer: Schema.Boolean } },
  ({ forCareer }) =>
    Random.nextIntBetween(1, 2147483647).pipe(
      Effect.map((seed) =>
        AppMessage.CompletedDrawSeed({ seed, forCareer })
      )
    )
)

const seatTaken = Effect.match({
  onSuccess: (seat: Seat) => AppMessage.SucceededTakeSeat({ seat }),
  onFailure: (problem: RoomProblem) => AppMessage.FailedTakeSeat({ problem })
})

export const CreateRoom = Command.make(
  "CreateRoom",
  { args: { pace: Pace } },
  ({ pace }) => createRoom(pace).pipe(seatTaken)
)

export const JoinRoom = Command.make(
  "JoinRoom",
  { args: { code: Schema.String } },
  ({ code }) => joinRoom(code).pipe(seatTaken)
)

export const ForgetSeat = Command.make(
  "ForgetSeat",
  { args: { code: Schema.String } },
  ({ code }) => forgetSeat(code).pipe(Effect.as(Component.noop))
)

const problems: Record<RoomProblem, string> = {
  Full: "Two people are already playing this match.",
  Gone: "This invitation has run out, or was taken back.",
  TooMany: "That was a lot of tries. Wait a minute, then try again.",
  Offline: "The server can't be reached. Check your connection and try again."
}

const STORAGE_KEY = "chessball.career"

const saveCareer = (career: Career): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(career))
    }
  } catch {
    return
  }
}

const clearCareer = (): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    return
  }
}

const MUTED_KEY = "chessball.muted"

const saveMuted = (muted: boolean): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(MUTED_KEY, String(muted))
    }
  } catch {
    return
  }
}

const loadMuted = (): boolean => {
  try {
    return typeof localStorage !== "undefined" &&
      localStorage.getItem(MUTED_KEY) === "true"
  } catch {
    return false
  }
}

const BROADCAST_KEY = "chessball.broadcast"

const saveBroadcast = (broadcast: boolean): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(BROADCAST_KEY, String(broadcast))
    }
  } catch {
    return
  }
}

const loadBroadcast = (): boolean => {
  try {
    return typeof localStorage === "undefined" ||
      localStorage.getItem(BROADCAST_KEY) !== "false"
  } catch {
    return true
  }
}

const loadCareer = (): Career | null => {
  try {
    if (typeof localStorage === "undefined") return null
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw === null
      ? null
      : Schema.decodeUnknownSync(Career)(JSON.parse(raw))
  } catch {
    return null
  }
}

const LEDGER_KEY = "chessball.ledger"

const saveLedger = (ledger: Ledger): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger))
    }
  } catch {
    return
  }
}

const loadLedger = (): Ledger => {
  try {
    if (typeof localStorage === "undefined") return emptyLedger
    const raw = localStorage.getItem(LEDGER_KEY)
    return raw === null
      ? emptyLedger
      : Schema.decodeUnknownSync(Ledger)(JSON.parse(raw))
  } catch {
    return emptyLedger
  }
}

const opponents: Record<Opponent, readonly [title: string, text: string]> = {
  Amateur: ["Amateur", "Sees the obvious, misjudges the rest."],
  Professional: ["Professional", "Plans most of a turn ahead."],
  Grandmaster: ["Grandmaster", "Plays the whole turn before it starts."],
  Friend: ["A friend", "Two people, one screen."],
  Online: [
    "A friend online",
    `Send a link and play on two screens, ${TURN_SECONDS} seconds a turn.`
  ]
}

const paces: Record<Pace, string> = {
  Blitz: "Blitz",
  Rapid: "Rapid",
  Classical: "Classical"
}

const turnsEach = (pace: Pace): number =>
  Math.round(Math.ceil(45 / minutesPerTurn[pace]))

const AppDef = Html.component({
  name: "App",
  model: Schema.Struct({
    mode: Mode,
    opponent: Opponent,
    manager: Schema.NullOr(ManagerId),
    pace: Pace,
    /** The dice of the match being played. `null` shows the set-up. */
    seed: Schema.NullOr(Schema.Number),
    career: Schema.NullOr(Career),
    /** Showing the pre-match touchline briefing and decision. */
    touchline: Schema.Boolean,
    draft: Schema.NullOr(Draft),
    over: Schema.NullOr(Outcome),
    /** Completed runs and rival records, kept across careers. */
    ledger: Ledger,
    muted: Schema.Boolean,
    broadcast: Schema.Boolean,
    /** This player's place in an online match. */
    seat: Schema.NullOr(Seat),
    /** The match that the address invites to. */
    invite: Schema.NullOr(Schema.String),
    /** Waiting for the server to give out a seat. */
    seating: Schema.Boolean,
    problem: Schema.NullOr(RoomProblem)
  }),
  message: AppMessage
})

const problemText = AppDef.fragment((h, problem: RoomProblem | null) =>
  h.p.class("setup-problem").attr("role", "alert").children(
    problem === null ? "" : problems[problem]
  )
)

const inviteScreen = AppDef.fragment((
  h,
  { problem, seating }: {
    readonly problem: RoomProblem | null
    readonly seating: boolean
  }
) => {
  const closed = problem === "Full" || problem === "Gone"
  return h.main.class("career-screen").children(
    h.section.class("career-over").children(
      h.p.class("career-kicker").children("Chess Ball"),
      h.h1("A friend wants a match"),
      h.p.class("career-lead").children(
        `Football on a chessboard, in turns of ${TURN_SECONDS} seconds. You play Ebony, and the match starts as soon as you join.`
      ),
      problemText(h, problem),
      h.div.class("setup-actions").children(
        !closed &&
          h.button.attr("type", "button").class(
            "button button-primary button-large"
          ).disabled(seating).on("click", AppMessage.ClickedJoin())
            .children(seating ? "Joining…" : "Join match"),
        h.button.attr("type", "button").class("button button-quiet")
          .on("click", AppMessage.ClickedDeclineInvite()).children(
            closed ? "Go to set-up" : "Not now"
          )
      )
    )
  )
})

const rivalText = (upgrade: Upgrade): string =>
  upgradeText(upgrade)
    .replace(/^Choose a [^.]+\. /, "")
    .replace("Add a Pawn to your squad.", "Adds a Pawn to their squad.")
    .replace("Your side gets", "Their side gets")

const effectChips = <M>(
  h: Html.H<M>,
  effects: TalkOption["effects"]
) =>
  h.div.class("talk-effects").children(
    effects.map((effect, index) =>
      h.span.key(String(index)).class(
        "effect-chip",
        effectIsCost(effect) ? "is-cost" : "is-boon"
      ).children(effectText(effect))
    )
  )

const runSummary = (run: RunRecord): string =>
  run.champion
    ? "Last run: champion."
    : `Last run: out in round ${run.cleared + 1} against ${
      managerFor(run.seed, run.cleared).name
    }.`

const ledgerBlock = <M>(h: Html.H<M>, ledger: Ledger) => {
  const rivals = Object.entries(ledger.rivals)
    .flatMap(([id, record]) => {
      const manager = managers.find((candidate) => candidate.id === id)
      return manager === undefined ? [] : [{ manager, record }]
    })
    .sort((a, b) =>
      (b.record.wins + b.record.losses) - (a.record.wins + a.record.losses)
    )
    .slice(0, 4)
  const last = ledger.runs[0]
  if (last === undefined && rivals.length === 0) return null
  const titles = ledger.runs.filter((run) => run.champion).length
  const tally = (record: { wins: number; losses: number }) =>
    record.wins === 0 && record.losses === 0
      ? "Not played yet"
      : `You ${record.wins}–${record.losses}`
  return h.section.class("ledger").attr("aria-labelledby", "ledger-title")
    .children(
      h.div.class("ledger-head").children(
        h.h2.attr("id", "ledger-title").children("Club ledger"),
        h.span.class("ledger-count").children(
          `${ledger.runs.length} run${
            ledger.runs.length === 1 ? "" : "s"
          } · ${titles} title${titles === 1 ? "" : "s"}`
        )
      ),
      last !== undefined &&
        h.p.class("ledger-last").children(
          `${runSummary(last)}${
            last.topScorer === null
              ? ""
              : ` Top scorer: ${last.topScorer.name} (${last.topScorer.goals} ${
                last.topScorer.goals === 1 ? "goal" : "goals"
              }).`
          }`
        ),
      rivals.length > 0 &&
        h.ul.class("ledger-list").children(
          rivals.map(({ manager, record }) =>
            h.li.key(manager.id).class("ledger-rival").children(
              RivalCrest(h, manager, "small"),
              h.span.class("ledger-rival-name").children(
                h.span.class("ledger-name").children(manager.name),
                h.span.class("ledger-epithet").children(manager.moniker)
              ),
              h.span.class("ledger-record").children(tally(record))
            )
          )
        )
    )
}

const rivalCard = AppDef.fragment((
  h,
  { manager, rival, ledger }: {
    readonly manager: Manager
    readonly rival: ReturnType<typeof rivalSetup>
    readonly ledger: Ledger
  }
) => {
  const extras = rivalExtras(rival)
  const upgradeRow = (upgrade: Upgrade, tag: string | null) =>
    h.div.class("rival-upgrade").children(
      UpgradeIcon(h, upgrade),
      h.div.class("rival-upgrade-text").children(
        h.span.class("rival-upgrade-title").children(
          tag === null ? upgradeTitle(upgrade) : [
            h.span.class("rival-signature-tag").children(tag),
            upgradeTitle(upgrade)
          ]
        ),
        h.span.class("rival-upgrade-detail").children(rivalText(upgrade))
      )
    )
  return h.section.class("rival-card").attr(
    "aria-label",
    `Rival manager ${manager.name}`
  ).children(
    h.div.class("rival-intro").children(
      RivalCrest(h, manager, "large"),
      h.div.class("rival-story").children(
        h.p.class("rival-club").children(
          `${manager.club} · ${manager.moniker}`
        ),
        h.h2.class("rival-name").children(manager.name),
        h.blockquote.class("rival-quote").children(
          `“${manager.lines.Greeting}”`
        ),
        h.p.class("rival-creed").children(manager.report),
        RivalTraits(h, manager),
        h.p.class("rival-h2h").children(
          rivalrySummary(manager.id, ledger.rivals[manager.id])
        )
      )
    ),
    h.div.class("rival-armoury").children(
      h.p.class("rival-armoury-title").children("What they bring"),
      rival.signature !== null && upgradeRow(rival.signature, "Signature"),
      extras.length > 0
        ? extras.map((upgrade, index) =>
          h.div.key(`extra-${index}`).children(upgradeRow(upgrade, null))
        )
        : null,
      rival.signature === null && extras.length === 0 &&
        h.p.class("rival-plain").children(
          rival.neutralised === null
            ? "No upgrades to speak of. Just eight pieces and a plan."
            : "Nothing left but the basics. Your scouts saw to that."
        ),
      rival.neutralised !== null &&
        h.p.class("rival-scouted").children(
          `Scouted away this match: ${upgradeTitle(rival.neutralised)}`
        )
    )
  )
})

const talkPanel = AppDef.fragment((
  h,
  { talk, chosen }: {
    readonly talk: Talk
    readonly chosen: TalkOption | undefined
  }
) =>
  h.section.class(
    "talk-card",
    chosen !== undefined && "is-settled"
  ).attr("aria-labelledby", "talk-title").children(
    h.p.class("career-kicker").children("Touchline decision"),
    h.h2.attr("id", "talk-title").children(talk.title),
    h.p.class("talk-prompt").children(talk.prompt),
    h.div.class("talk-options").children(
      talk.options.map((option) => {
        const locked = chosen?.id === option.id
        return h.button.key(option.id).attr("type", "button")
          .class("talk-option", locked && "is-chosen")
          .disabled(chosen !== undefined)
          .on("click", AppMessage.ClickedTalk({ option: option.id }))
          .children(
            h.span.class("talk-option-title").children(option.title),
            h.span.class("talk-option-text").children(option.text),
            effectChips(h, option.effects),
            locked && h.span.class("talk-locked").children("Locked in")
          )
      })
    )
  )
)

const briefingScreen = AppDef.fragment((
  h,
  { career, ledger }: { readonly career: Career; readonly ledger: Ledger }
) => {
  const manager = managerFor(career.seed, career.round)
  const rival = rivalSetup(career)
  const talk = talkFor(career)
  const chosen = chosenOption(talk, career.talk)
  return h.main.class("career-screen").children(
    h.div.class("career-head").children(
      h.div.children(
        h.p.class("career-kicker").children(
          `Career · Round ${career.round + 1} of ${CAREER_ROUNDS} · Matchday`
        ),
        h.h1("The touchline"),
        h.p.class("career-next").children(
          `Facing ${manager.name}, ${manager.moniker} · ${manager.level} opposition`
        )
      ),
      h.button.attr("type", "button").class("button button-quiet")
        .on("click", AppMessage.ClickedAbandonCareer()).children(
          "Abandon run"
        )
    ),
    rivalCard(h, { manager, rival, ledger }),
    talkPanel(h, { talk, chosen }),
    chosen !== undefined && h.div.class("briefing-actions").children(
      h.button.attr("type", "button").class(
        "button button-primary button-large"
      ).on("click", AppMessage.ClickedKickOffMatch()).children(
        `Kick off round ${career.round + 1}`
      )
    )
  )
})

const setUp = AppDef.fragment((
  h,
  model: {
    readonly mode: Mode
    readonly opponent: Opponent
    readonly manager: ManagerId | null
    readonly pace: Pace
    readonly broadcast: boolean
    readonly career: Career | null
    readonly ledger: Ledger
    readonly seating: boolean
    readonly problem: RoomProblem | null
  }
) => {
  const saved = model.career
  const savedRival = saved === null ? null : rivalSetup(saved)
  const quick = model.mode === "Quick"
  return h.main.class("setup").children(
    h.div.class("setup-board").attr("aria-hidden", "true").children(
      Kind.literals.map((kind, index) =>
        h.div.class(
          "setup-square",
          index % 2 === 0 ? "piece-ivory" : "piece-ebony"
        ).children(Figure(h, kind, index % 2 === 0 ? "Ivory" : "Ebony"))
      )
    ),
    h.div.class("setup-form").children(
      h.h1("Chess Ball"),
      h.p.class("setup-lead").children(
        "Football on a chessboard. Eight pieces a side run, pass and shoot along their own lines, and you command them one turn at a time."
      ),
      h.fieldset.children(
        h.legend("Mode"),
        h.div.class("choices choices-mode").children(
          [["Quick", "Quick match", "One match, standard squads."] as const,
            ["Career", "Career", `A gauntlet of ${CAREER_ROUNDS} matches with upgrades.`] as const]
            .map(([value, title, text]) =>
              h.label.class("choice").children(
                h.input.attrs({ type: "radio", name: "mode", value })
                  .checked(model.mode === value)
                  .on("change", AppMessage.PickedMode({ mode: value })),
                h.span.class("choice-title").children(title),
                h.span.class("choice-text").children(text)
              )
            )
        )
      ),
      quick
        ? h.fieldset.children(
          h.legend("Choose your rival"),
          h.div.class("choices choices-opponent").children(
            managers.map((manager) =>
              h.label.class("choice", "choice-rival").children(
                h.input.attrs({
                  type: "radio",
                  name: "opponent",
                  value: manager.id
                })
                  .checked(model.manager === manager.id)
                  .on(
                    "change",
                    AppMessage.PickedManager({ manager: manager.id })
                  ),
                RivalCrest(h, manager, "medium"),
                h.span.class("choice-copy").children(
                  h.span.class("choice-title").children(manager.name),
                  h.span.class("choice-meta").children(
                    manager.moniker,
                    h.span.class("choice-level").children(manager.level)
                  )
                )
              )
            )
          )
        )
        : h.p.class("setup-career-blurb").children(
          `${CAREER_ROUNDS} matches against rising opposition, each round led by its own rival manager with a style and a signature trick. Before every match, make a touchline decision that shapes the odds. Win to draft an upgrade for your squad; a loss ends the run, and level matches are settled on penalties. Completed runs and your record against each rival go in the club ledger.`
        ),
      quick && model.manager !== null &&
        rivalDossier(
          h,
          managerOf(model.manager),
          model.ledger.rivals[model.manager]
        ),
      quick && h.fieldset.children(
        h.legend("Or play a person"),
        h.div.class("choices choices-person").children(
          (["Friend", "Online"] as const).map((opponent) =>
            h.label.class("choice").children(
              h.input.attrs({
                type: "radio",
                name: "opponent",
                value: opponent
              })
                .checked(model.manager === null && model.opponent === opponent)
                .on("change", AppMessage.PickedOpponent({ opponent })),
              h.span.class("choice-copy").children(
                h.span.class("choice-title").children(
                  opponents[opponent][0]
                ),
                h.span.class("choice-text").children(
                  opponents[opponent][1]
                )
              )
            )
          )
        )
      ),
      h.fieldset.children(
        h.legend("Time control"),
        h.div.class("choices choices-pace").children(
          Pace.literals.map((pace) =>
            h.label.class("choice").children(
              h.input.attrs({ type: "radio", name: "pace", value: pace })
                .checked(model.pace === pace)
                .on("change", AppMessage.PickedPace({ pace })),
              h.span.class("choice-title").children(paces[pace]),
              h.span.class("choice-text").children(
                `${turnsEach(pace)} turns each`
              )
            )
          )
        )
      ),
      h.fieldset.children(
        h.legend("Presentation"),
        h.div.class("choices choices-presentation").children(
          ([["Broadcast", "Intro, goal shows, lower-thirds and crowd momentum."],
            ["Plain", "Just the board and the commentary log."]] as const).map(
            ([title, text]) => {
              const broadcast = title === "Broadcast"
              return h.label.class("choice").children(
                h.input.attrs({
                  type: "radio",
                  name: "presentation",
                  value: title
                }).checked(model.broadcast === broadcast)
                  .on(
                    "change",
                    AppMessage.PickedPresentation({ broadcast })
                  ),
                h.span.class("choice-title").children(title),
                h.span.class("choice-text").children(text)
              )
            }
          )
        )
      ),
      quick
        ? h.div.class("setup-kick-off").children(
          h.button.attr("type", "button").class(
            "button button-primary button-large"
          ).disabled(model.seating)
            .on("click", AppMessage.ClickedKickOff()).children(
              model.opponent !== "Online"
                ? "Kick off"
                : model.seating
                ? "Creating link…"
                : "Create invitation link"
            ),
          problemText(h, model.problem)
        )
        : h.div.class("career-entry").children(
          saved !== null
            ? h.div.class("career-save").children(
              h.p.class("career-save-text").children(
                `Saved run · Round ${
                  Math.min(saved.round + 1, CAREER_ROUNDS)
                } of ${CAREER_ROUNDS} · ${saved.squad.length} pieces${
                  saved.pending
                    ? " · upgrade waiting"
                    : savedRival === null
                    ? ""
                    : ` · next: ${savedRival.manager.name}, ${savedRival.manager.moniker}`
                }`
              ),
              h.div.class("setup-actions").children(
                h.button.attr("type", "button").class(
                  "button button-primary button-large"
                ).on("click", AppMessage.ClickedContinueCareer()).children(
                  saved.pending ? "Choose upgrade" : "Continue career"
                ),
                h.button.attr("type", "button").class("button button-quiet")
                  .on("click", AppMessage.ClickedStartCareer()).children(
                    "New career"
                  ),
                h.button.attr("type", "button").class("button button-quiet")
                  .on("click", AppMessage.ClickedAbandonCareer()).children(
                    "Abandon"
                  )
              )
            )
            : h.button.attr("type", "button").class(
              "button button-primary button-large"
            ).on("click", AppMessage.ClickedStartCareer()).children(
              "Start career"
            ),
          ledgerBlock(h, model.ledger)
        )
    )
  )
})

const draftScreen = AppDef.fragment((
  h,
  career: Career,
  draft: Draft,
  ledger: Ledger
) => {
  const chosen = draft.chosen
  const cleared = career.round
  const nextRivalSetup = rivalSetup(career)
  const nextRival = nextRivalSetup.manager
  const nextUpgrades = nextRivalSetup.upgrades.map(upgradeTitle).join(", ")
  const beaten = cleared > 0 ? managerFor(career.seed, cleared - 1) : undefined
  return h.main.class("career-screen").children(
    h.div.class("career-head").children(
      h.div.children(
        h.p.class("career-kicker").children(
          `Career · ${cleared} of ${CAREER_ROUNDS} matches won`
        ),
        h.h1(
          draft.applied !== null
            ? "Upgrade applied"
            : chosen !== null
            ? "Choose a piece"
            : "Choose an upgrade"
        ),
        h.p.class("career-next").children(
          `Next: Round ${Math.min(career.round + 1, CAREER_ROUNDS)} · ${
            nextRival.name
          }, ${nextRival.moniker} (${nextRival.level}) with ${
            nextRivalSetup.upgrades.length
          } upgrade${
            nextRivalSetup.upgrades.length === 1 ? "" : "s"
          }${nextUpgrades.length > 0 ? `: ${nextUpgrades}` : ""}`
        )
      ),
      h.button.attr("type", "button").class("button button-quiet")
        .on("click", AppMessage.ClickedAbandonCareer()).children(
          "Abandon run"
        )
    ),
    beaten !== undefined && h.blockquote.class("vanquished").children(
      RivalCrest(h, beaten, "small"),
      h.span.class("vanquished-text").children(
        h.span.class("vanquished-quote").children(
          `“${beaten.lines.FullTimeLost}”`
        ),
        h.span.class("vanquished-name").children(
          `— ${beaten.name}, ${beaten.moniker}`
        )
      )
    ),
    h.aside.class("next-rival").style({ "--manager": nextRival.colour })
      .children(
        RivalCrest(h, nextRival, "medium"),
        h.div.class("next-rival-copy").children(
          h.p.class("next-rival-report").children(nextRival.report),
          RivalTraits(h, nextRival),
          h.p.class("next-rival-line").children(
            rivalrySummary(nextRival.id, ledger.rivals[nextRival.id])
          )
        )
      ),
    draft.applied !== null
      ? h.section.class("career-applied").children(
        h.p.class("career-applied-text").children(draft.applied),
        h.button.attr("type", "button").class(
          "button button-primary button-large"
        ).on("click", AppMessage.ClickedNextMatch()).children(
          `To matchday ${Math.min(career.round + 1, CAREER_ROUNDS)}`
        )
      )
      : chosen !== null
      ? h.section.class("draft-target").children(
        h.div.class("upgrade-card upgrade-chosen").children(
          h.div.class("upgrade-chosen-head").children(
            UpgradeIcon(h, chosen),
            h.h2(upgradeTitle(chosen))
          ),
          h.p(upgradeText(chosen))
        ),
        h.div.class("piece-picker").children(
          eligibleTargets(career.squad, chosen).map((piece) =>
            h.button.key(piece.id).attr("type", "button")
              .class("pick-piece")
              .on("click", AppMessage.ClickedPiece({ id: piece.id }))
              .children(
                h.span.class(
                  "pick-figure",
                  `piece-${piece.side.toLowerCase()}`
                ).children(
                  Figure(h, piece.kind, piece.side, otherKindsOf(piece))
                ),
                h.span.class("pick-name").children(piece.name),
                h.span.class("pick-kind").children(
                  piece.kinds.join(" + ")
                ),
                piece.abilities.length > 0 &&
                  h.span.class("pick-traits").children(
                    piece.abilities.map((ability) => abilityNames[ability])
                      .join(", ")
                  )
              )
          )
        ),
        h.button.attr("type", "button").class("button button-quiet")
          .on("click", AppMessage.ClickedCancelUpgrade()).children(
            "Back to upgrades"
          )
      )
      : h.section.class("draft-offer").children(
        h.div.class("draft-offer-head").children(
          h.p.class("career-lead").children(
            "Pick one upgrade for the next match."
          ),
          career.rerolls > 0 &&
            h.button.attr("type", "button").class("button button-quiet")
              .on("click", AppMessage.ClickedReroll()).children(
                h.span.class("button-glyph").children(Glyph(h, "reroll")),
                "Reroll draft"
              )
        ),
        h.div.class("upgrade-options").children(
          draft.options.map((upgrade, index) =>
            h.button.key(`${upgrade._tag}-${index}`).attr(
              "type",
              "button"
            ).class("upgrade-card upgrade-option")
              .on("click", AppMessage.ClickedUpgrade({ upgrade }))
              .children(
                h.span.class("upgrade-top").children(
                  UpgradeIcon(h, upgrade),
                  h.span.class("upgrade-number").children(
                    String(index + 1)
                  )
                ),
                h.span.class("upgrade-title").children(
                  upgradeTitle(upgrade)
                ),
                h.span.class("upgrade-text").children(
                  upgradeText(upgrade)
                )
              )
          )
        )
      )
  )
})

const awards: ReadonlyArray<
  readonly [feat: keyof Tally, title: string, one: string, many: string]
> = [
  ["goals", "Top scorer", "goal", "goals"],
  ["assists", "Top assister", "assist", "assists"],
  ["passes", "Best passer", "completed pass", "completed passes"],
  ["tackles", "Best tackler", "tackle", "tackles"],
  ["interceptions", "Best interceptor", "interception", "interceptions"],
  ["saves", "Safest hands", "save", "saves"]
]

const namesOf = (pieces: ReadonlyArray<Piece>): string =>
  pieces.length > 2
    ? `${pieces[0]!.name} and ${pieces.length - 1} others`
    : pieces.map(({ name }) => name).join(" and ")

const awardList = AppDef.fragment((h, { squad, tallies }: Outcome) =>
  h.section.class("run-stats").attr("aria-labelledby", "run-stats-title")
    .children(
      h.h2.attr("id", "run-stats-title").children("Best of the run"),
      h.ul.class("awards").children(
        awards.map(([feat, title, one, many]) => {
          const { count, pieces } = leadersIn(squad, tallies, feat)
          const best = pieces[0]
          return h.li.key(feat).class("award").children(
            h.span.class("award-figure", "piece-ivory").children(
              best !== undefined &&
                Figure(h, best.kind, best.side, otherKindsOf(best))
            ),
            h.span.class("award-text").children(
              h.span.class("award-title").children(title),
              h.span.class("award-name").children(
                best === undefined ? "Nobody" : namesOf(pieces)
              ),
              h.span.class("award-count").children(
                `${count} ${count === 1 ? one : many}${
                  pieces.length > 1 ? " each" : ""
                }`
              )
            )
          )
        })
      )
    )
)

const overScreen = AppDef.fragment((
  h,
  over: Outcome
) => {
  const lastRound = over.won ? CAREER_ROUNDS - 1 : over.cleared
  const last = managerFor(over.seed, lastRound)
  const road = Array.from({ length: lastRound + 1 }, (_, round) => ({
    round,
    manager: managerFor(over.seed, round),
    won: over.won || round < over.cleared
  }))
  const quote = over.won ? last.lines.FullTimeLost : last.lines.FullTimeWon
  return h.main.class("career-screen").children(
    h.section.class("career-over").children(
      h.p.class("career-kicker").children("Career"),
      h.h1(over.won ? "Champions" : "Run over"),
      h.p.class("career-lead").children(
        over.won
          ? `You won all ${CAREER_ROUNDS} matches and built a squad worth remembering.`
          : `You won ${over.cleared} of ${CAREER_ROUNDS} matches before the run ended.`
      ),
      h.blockquote.class("final-word").children(
        RivalCrest(h, last, "large"),
        h.span.class("final-word-text").children(
          h.span.class("final-word-quote").children(`“${quote}”`),
          h.span.class("final-word-name").children(
            `— ${last.name}, ${last.moniker}`
          )
        )
      ),
      h.section.class("run-road").attr("aria-labelledby", "run-road-title")
        .children(
          h.h2.attr("id", "run-road-title").children(
            over.won ? "The road to the title" : "The road"
          ),
          h.ol.class("road-list").children(
            road.map(({ round, manager, won }) =>
              h.li.key(String(round)).class(
                "road-step",
                won ? "is-win" : "is-loss"
              ).children(
                h.span.class("road-round").children(`Round ${round + 1}`),
                RivalCrest(h, manager, "small"),
                h.span.class("road-name").children(
                  h.span.class("road-manager").children(manager.name),
                  h.span.class("road-epithet").children(
                    `${manager.moniker} · ${manager.club}`
                  )
                ),
                h.span.class("road-result").children(won ? "Won" : "Out")
              )
            )
          )
        ),
      awardList(h, over),
      h.button.attr("type", "button").class(
        "button button-primary button-large"
      ).on("click", AppMessage.ClickedBackToSetup()).children(
        "Back to set-up"
      )
    )
  )
})

const applyDraft = (
  career: Career,
  draft: Draft,
  upgrade: Upgrade,
  chosenId: string | null
): {
  readonly career: Career
  readonly draft: Draft
} => {
  const applied = applyUpgrade(career, upgrade, chosenId)
  const next = {
    ...career,
    squad: applied.squad,
    orders: applied.orders,
    substitution: applied.substitution,
    pending: false,
    extraDraft: false
  }
  saveCareer(next)
  return {
    career: next,
    draft: { ...draft, chosen: null, applied: applied.summary }
  }
}

export const App = AppDef.make({
  init: () => {
    const saved = loadCareer()
    const code = matchInAddress()
    const invite = code !== null && isRoomCode(code) ? code : null
    const openingRival = managerOf(careerManager(0))
    return {
      mode: saved === null ? "Quick" as const : "Career" as const,
      opponent: openingRival.level,
      manager: openingRival.id,
      pace: saved?.pace ?? "Rapid" as const,
      seed: null,
      career: saved,
      touchline: false,
      draft: null,
      over: null,
      ledger: loadLedger(),
      muted: loadMuted(),
      broadcast: loadBroadcast(),
      seat: invite === null ? null : savedSeat(invite),
      invite,
      seating: false,
      problem: null
    }
  },

  update: {
    PickedMode: ($, { mode }) => $.evolve({ mode, problem: null }),
    PickedOpponent: ($, { opponent }) =>
      $.evolve({ opponent, manager: null, problem: null }),
    PickedManager: ($, { manager }) =>
      $.evolve({
        manager,
        opponent: managerOf(manager).level,
        problem: null
      }),
    PickedPace: ($, { pace }) => $.evolve({ pace }),
    PickedPresentation: ($, { broadcast }) => {
      saveBroadcast(broadcast)
      return $.evolve({ broadcast })
    },
    ClickedKickOff: ($) =>
      $.model.opponent !== "Online"
        ? $.run(DrawSeed.make({ forCareer: false }))
        : $.model.seating
        ? $.model
        : $.evolve({ seating: true, problem: null })
          .run(CreateRoom.make({ pace: $.model.pace })),
    ClickedJoin: ($) =>
      $.model.seating || $.model.invite === null
        ? $.model
        : $.evolve({ seating: true, problem: null })
          .run(JoinRoom.make({ code: $.model.invite })),
    ClickedDeclineInvite: ($) =>
      $.model.invite === null
        ? $.model
        : $.evolve({ invite: null, seating: false, problem: null })
          .run(ForgetSeat.make({ code: $.model.invite })),
    SucceededTakeSeat: ($, { seat }) =>
      $.evolve({ seat, invite: null, seating: false }),
    FailedTakeSeat: ($, { problem }) => $.evolve({ problem, seating: false }),
    ClickedStartCareer: ($) =>
      $.run(DrawSeed.make({ forCareer: true })),
    ClickedContinueCareer: ($) => {
      const { career } = $.model
      if (career === null) return $.model
      if (career.pending) {
        const completedRound = Math.max(0, career.round - 1)
        return $.evolve({
          draft: {
            options: upgradeOptions(career, completedRound),
            chosen: null,
            applied: null
          },
          touchline: false,
          over: null,
          seed: null
        })
      }
      return $.evolve({
        touchline: true,
        draft: null,
        over: null,
        seed: null
      })
    },
    CompletedDrawSeed: ($, { seed, forCareer }) => {
      if (!forCareer) return $.evolve({ seed, touchline: false })
      const career = newCareer({
        seed,
        pace: $.model.pace,
        squad: lineUp("Ivory")
      })
      saveCareer(career)
      return $.evolve({
        career,
        touchline: true,
        draft: null,
        over: null,
        seed: null
      })
    },
    ClickedTalk: ($, { option }) => {
      const { career, touchline } = $.model
      if (career === null || !touchline || career.talk !== null) return $.model
      const talk = talkFor(career)
      const picked = talk.options.find((candidate) => candidate.id === option)
      if (picked === undefined) return $.model
      const next = applyTalk(career, picked)
      saveCareer(next)
      return $.evolve({ career: next })
    },
    ClickedKickOffMatch: ($) => {
      const { career, touchline } = $.model
      if (career === null || !touchline || career.talk === null) return $.model
      return $.evolve({ seed: matchSeed(career), touchline: false })
    },
    ClickedUpgrade: ($, { upgrade }) => {
      const { career, draft } = $.model
      if (career === null || draft === null) return $.model
      if (upgradeNeedsTarget(upgrade)) {
        return $.evolve({
          draft: { ...draft, chosen: upgrade, applied: null }
        })
      }
      const next = applyDraft(career, draft, upgrade, null)
      return $.evolve(next)
    },
    ClickedReroll: ($) => {
      const { career, draft } = $.model
      if (
        career === null || draft === null || career.rerolls <= 0 ||
        draft.chosen !== null || draft.applied !== null
      ) return $.model
      const next = { ...career, rerolls: career.rerolls - 1 }
      saveCareer(next)
      return $.evolve({
        career: next,
        draft: {
          options: upgradeOptions(
            next,
            Math.max(0, next.round - 1)
          ),
          chosen: null,
          applied: null
        }
      })
    },
    ClickedCancelUpgrade: ($) => {
      const { draft } = $.model
      return draft === null
        ? $.model
        : $.evolve({ draft: { ...draft, chosen: null } })
    },
    ClickedPiece: ($, { id }) => {
      const { career, draft } = $.model
      if (career === null || draft === null || draft.chosen === null) {
        return $.model
      }
      const next = applyDraft(career, draft, draft.chosen, id)
      return $.evolve(next)
    },
    ClickedNextMatch: ($) => {
      const { career, draft } = $.model
      if (career === null || draft === null || draft.applied === null) {
        return $.model
      }
      return $.evolve({ seed: null, draft: null, touchline: true })
    },
    ClickedAbandonCareer: ($) => {
      clearCareer()
      return $.evolve({
        career: null,
        seed: null,
        touchline: false,
        draft: null,
        over: null
      })
    },
    ClickedBackToSetup: ($) =>
      $.evolve({ seed: null, touchline: false, draft: null, over: null }),
    CareerFinished: ($, { won, tallies: played }) => {
      const { career } = $.model
      if (career === null) return $.model
      const { squad } = career
      const tallies = addTallies(career.tallies, played, squad)
      const finish = (
        champion: boolean,
        cleared: number,
        ledger: Ledger
      ) => {
        const recorded = recordRun(ledger, {
          seed: career.seed,
          champion,
          cleared,
          squad,
          tallies
        })
        saveLedger(recorded)
        clearCareer()
        return $.evolve({
          career: null,
          seed: null,
          touchline: false,
          draft: null,
          ledger: recorded,
          over: { won: champion, cleared, seed: career.seed, squad, tallies }
        })
      }
      if (!won) return finish(false, career.round, $.model.ledger)
      if (career.round + 1 >= CAREER_ROUNDS) {
        return finish(true, CAREER_ROUNDS, $.model.ledger)
      }
      const completedRound = career.round
      const next: Career = {
        ...career,
        round: career.round + 1,
        pending: true,
        tallies,
        bonusOrders: 0,
        bonusSubstitution: false,
        talk: null,
        blocked: false
      }
      saveCareer(next)
      return $.evolve({
        career: next,
        seed: null,
        touchline: false,
        over: null,
        draft: {
          options: upgradeOptions(next, completedRound),
          chosen: null,
          applied: null
        }
      })
    },
    RivalrySettled: ($, { manager, won, goalsFor, goalsAgainst }) => {
      const rivals = recordRivalry($.model.ledger.rivals, manager, {
        won,
        goalsFor,
        goalsAgainst
      })
      const ledger = { ...$.model.ledger, rivals }
      saveLedger(ledger)
      return $.evolve({ ledger })
    },
    LeftGame: ($) => {
      const { seat } = $.model
      const left = $.evolve({
        seed: null,
        touchline: false,
        draft: null,
        over: null,
        seat: null,
        invite: null
      })
      return seat === null ? left : left.run(ForgetSeat.make({ code: seat.code }))
    },
    ToggledSound: ($) => {
      const muted = !$.model.muted
      saveMuted(muted)
      return $.evolve({ muted })
    }
  },

  head: () => [Head.title("Chess Ball")],

  view: (h, model) => {
    const careerRivalSetup = model.career === null
      ? undefined
      : rivalSetup(model.career)
    const careerRival = careerRivalSetup?.manager.id
    const careerRecord = careerRival === undefined
      ? undefined
      : model.ledger.rivals[careerRival]
    const quickRival = model.opponent === "Friend" || model.opponent === "Online"
      ? null
      : model.manager
    const quickRecord = quickRival === null
      ? undefined
      : model.ledger.rivals[quickRival]
    const onEmit = {
      Left: () => AppMessage.LeftGame(),
      CareerFinished: () => AppMessage.LeftGame(),
      RivalrySettled: (
        { manager, won, goalsFor, goalsAgainst }: {
          readonly manager: ManagerId
          readonly won: boolean
          readonly goalsFor: number
          readonly goalsAgainst: number
        }
      ) =>
        AppMessage.RivalrySettled({ manager, won, goalsFor, goalsAgainst }),
      ToggledSound: () => AppMessage.ToggledSound()
    }
    const screen = model.seat !== null
      ? "online"
      : model.invite !== null
      ? "invite"
      : model.seed !== null
      ? "game"
      : model.touchline && model.career !== null
      ? "touchline"
      : model.draft !== null && model.career !== null
      ? "draft"
      : model.over !== null
      ? "over"
      : "setup"
    return h.div.class("app").attr("data-screen", screen).children(
      model.seat !== null
        ? Game(h, {
          key: model.seat.code,
          props: {
            opponent: "Online",
            pace: model.seat.pace,
            seed: 0,
            muted: model.muted,
            seat: model.seat
          },
          onEmit
        })
        : model.invite !== null
        ? inviteScreen(h, model)
        : model.seed !== null
        ? model.mode === "Career" && model.career !== null &&
            careerRivalSetup !== undefined && careerRival !== undefined
          ? Game(h, {
            key: String(model.seed),
            props: {
              opponent: careerLevel(model.career),
              pace: model.career.pace,
              seed: model.seed,
              muted: model.muted,
              broadcast: model.broadcast,
              manager: careerRival,
              ...(careerRecord === undefined ? {} : { record: careerRecord }),
              career: {
                round: model.career.round,
                rounds: CAREER_ROUNDS,
                squad: model.career.squad,
                orders: matchOrders(model.career),
                substitution: matchSubstitution(model.career),
                opponentSquad: careerRivalSetup.squad,
                opponentOrders: careerRivalSetup.orders
              }
            },
            onEmit: {
              ...onEmit,
              CareerFinished: ({ won, tallies }) =>
                AppMessage.CareerFinished({ won, tallies })
            }
          })
          : Game(h, {
            key: String(model.seed),
            props: {
              opponent: model.opponent,
              pace: model.pace,
              seed: model.seed,
              muted: model.muted,
              broadcast: model.broadcast,
              ...(quickRival === null ? {} : { manager: quickRival }),
              ...(quickRecord === undefined ? {} : { record: quickRecord })
            },
            onEmit
          })
        : model.touchline && model.career !== null
        ? briefingScreen(h, { career: model.career, ledger: model.ledger })
        : model.draft !== null && model.career !== null
        ? draftScreen(h, model.career, model.draft, model.ledger)
        : model.over !== null
        ? overScreen(h, model.over)
        : setUp(h, model)
    )
  }
})
