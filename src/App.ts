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
  opponentSetup,
  Upgrade,
  upgradeNeedsTarget,
  upgradeOptions,
  upgradeText,
  upgradeTitle
} from "./domain/Career.ts"
import {
  careerManager,
  ManagerId,
  managerOf,
  managers
} from "./domain/Managers.ts"
import { minutesPerTurn, Pace } from "./domain/Match.ts"
import { Kind, lineUp, otherKindsOf, Piece } from "./domain/Piece.ts"
import {
  recordRivalry,
  RivalryLedger,
  rivalrySummary
} from "./domain/Rivalry.ts"
import {
  addTallies,
  leadersIn,
  type Tally,
  Tallies
} from "./domain/Scorebook.ts"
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
  squad: Schema.Array(Piece),
  tallies: Tallies
})
type Outcome = typeof Outcome.Type

export const AppMessage = UiSchema.TaggedEnum({
  PickedMode: { mode: Mode },
  PickedOpponent: { opponent: Opponent },
  PickedManager: { manager: ManagerId },
  PickedPace: { pace: Pace },
  ClickedKickOff: {},
  ClickedStartCareer: {},
  ClickedContinueCareer: {},
  CompletedDrawSeed: { seed: Schema.Number, forCareer: Schema.Boolean },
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

const RIVALRY_KEY = "chessball.rivalry"

const saveRivalry = (rivalry: RivalryLedger): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(RIVALRY_KEY, JSON.stringify(rivalry))
    }
  } catch {
    return
  }
}

const loadRivalry = (): RivalryLedger => {
  try {
    if (typeof localStorage === "undefined") return {}
    const raw = localStorage.getItem(RIVALRY_KEY)
    return raw === null
      ? {}
      : Schema.decodeUnknownSync(RivalryLedger)(JSON.parse(raw))
  } catch {
    return {}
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
    rivalry: RivalryLedger,
    pace: Pace,
    /** The dice of the match being played. `null` shows the set-up. */
    seed: Schema.NullOr(Schema.Number),
    career: Schema.NullOr(Career),
    draft: Schema.NullOr(Draft),
    over: Schema.NullOr(Outcome),
    muted: Schema.Boolean,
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

const setUp = AppDef.fragment((
  h,
  model: {
    readonly mode: Mode
    readonly opponent: Opponent
    readonly manager: ManagerId | null
    readonly rivalry: RivalryLedger
    readonly pace: Pace
    readonly career: Career | null
    readonly seating: boolean
    readonly problem: RoomProblem | null
  }
) => {
  const saved = model.career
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
          `${CAREER_ROUNDS} matches against rising opposition, each with their own manager and style. Win a match to draft an upgrade for one of your pieces or your squad; opponents gain one random upgrade for every stage you have cleared. A loss ends the run; level matches are settled on penalties.`
        ),
      quick && model.manager !== null &&
        rivalDossier(
          h,
          managerOf(model.manager),
          model.rivalry[model.manager]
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
        : saved !== null
        ? h.div.class("career-save").children(
          h.p.class("career-save-text").children(
            `Saved run · Round ${
              Math.min(saved.round + 1, CAREER_ROUNDS)
            } of ${CAREER_ROUNDS} · ${saved.squad.length} pieces${
              saved.pending ? " · upgrade waiting" : ""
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
        )
    )
  )
})

const draftScreen = AppDef.fragment((
  h,
  career: Career,
  draft: Draft,
  rivalry: RivalryLedger
) => {
  const chosen = draft.chosen
  const cleared = career.round
  const nextOpponent = opponentSetup(career)
  const nextUpgrades = nextOpponent.upgrades.map(upgradeTitle).join(", ")
  const nextRival = managerOf(careerManager(career.round))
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
            career.round
          } random upgrade${
            career.round === 1 ? "" : "s"
          }${nextUpgrades.length > 0 ? `: ${nextUpgrades}` : ""}`
        )
      ),
      h.button.attr("type", "button").class("button button-quiet")
        .on("click", AppMessage.ClickedAbandonCareer()).children(
          "Abandon run"
        )
    ),
    h.aside.class("next-rival").style({ "--manager": nextRival.colour })
      .children(
        RivalCrest(h, nextRival, "medium"),
        h.div.class("next-rival-copy").children(
          h.p.class("next-rival-report").children(nextRival.report),
          RivalTraits(h, nextRival),
          h.p.class("next-rival-line").children(
            rivalrySummary(nextRival.id, rivalry[nextRival.id])
          )
        )
      ),
    draft.applied !== null
      ? h.section.class("career-applied").children(
        h.p.class("career-applied-text").children(draft.applied),
        h.button.attr("type", "button").class(
          "button button-primary button-large"
        ).on("click", AppMessage.ClickedNextMatch()).children(
          `Kick off round ${Math.min(career.round + 1, CAREER_ROUNDS)}`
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
  const stopper = over.won ? undefined : managers[over.cleared]
  return h.main.class("career-screen").children(
    h.section.class("career-over").children(
      h.p.class("career-kicker").children("Career"),
      h.h1(over.won ? "Gauntlet cleared" : "Run over"),
      h.p.class("career-lead").children(
        over.won
          ? `You won all ${CAREER_ROUNDS} matches and built a squad worth remembering.`
          : `You won ${over.cleared} of ${CAREER_ROUNDS} matches before the run ended.`
      ),
      h.ol.class("run-rivals").attr("aria-label", "The gauntlet").children(
        managers.map((manager, index) =>
          h.li.key(manager.id).class(
            "run-rival",
            index < over.cleared && "is-beaten",
            stopper?.id === manager.id && "is-nemesis"
          ).style({ "--manager": manager.colour }).children(
            RivalCrest(h, manager, "small"),
            h.span.class("run-rival-copy").children(
              h.span.class("run-rival-name").children(manager.name),
              h.span.class("run-rival-moniker").children(
                stopper?.id === manager.id
                  ? `${manager.moniker} · stopped you`
                  : manager.moniker
              )
            )
          )
        )
      ),
      stopper !== undefined && h.p.class("run-nemesis").children(
        h.span.class("run-nemesis-speaker").children(
          `${stopper.shortName}: `
        ),
        stopper.lines.FullTimeWon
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
    pending: false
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
      rivalry: loadRivalry(),
      pace: saved?.pace ?? "Rapid" as const,
      seed: null,
      career: saved,
      draft: null,
      over: null,
      muted: loadMuted(),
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
          over: null,
          seed: null
        })
      }
      return $.evolve({
        seed: matchSeed(career),
        draft: null,
        over: null
      })
    },
    CompletedDrawSeed: ($, { seed, forCareer }) => {
      if (!forCareer) return $.evolve({ seed })
      const career = newCareer({
        seed,
        pace: $.model.pace,
        squad: lineUp("Ivory")
      })
      saveCareer(career)
      return $.evolve({
        career,
        draft: null,
        over: null,
        seed: matchSeed(career)
      })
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
      return $.evolve({ seed: matchSeed(career), draft: null })
    },
    ClickedAbandonCareer: ($) => {
      clearCareer()
      return $.evolve({
        career: null,
        seed: null,
        draft: null,
        over: null
      })
    },
    ClickedBackToSetup: ($) =>
      $.evolve({ seed: null, draft: null, over: null }),
    CareerFinished: ($, { won, tallies: played }) => {
      const { career } = $.model
      if (career === null) return $.model
      const { squad } = career
      const tallies = addTallies(career.tallies, played, squad)
      if (!won) {
        clearCareer()
        return $.evolve({
          career: null,
          seed: null,
          draft: null,
          over: { won: false, cleared: career.round, squad, tallies }
        })
      }
      if (career.round + 1 >= CAREER_ROUNDS) {
        clearCareer()
        return $.evolve({
          career: null,
          seed: null,
          draft: null,
          over: { won: true, cleared: CAREER_ROUNDS, squad, tallies }
        })
      }
      const completedRound = career.round
      const next = {
        ...career,
        round: career.round + 1,
        pending: true,
        tallies
      }
      saveCareer(next)
      return $.evolve({
        career: next,
        seed: null,
        over: null,
        draft: {
          options: upgradeOptions(next, completedRound),
          chosen: null,
          applied: null
        }
      })
    },
    RivalrySettled: ($, { manager, won, goalsFor, goalsAgainst }) => {
      const rivalry = recordRivalry($.model.rivalry, manager, {
        won,
        goalsFor,
        goalsAgainst
      })
      saveRivalry(rivalry)
      return $.evolve({ rivalry })
    },
    LeftGame: ($) => {
      const { seat } = $.model
      const left = $.evolve({
        seed: null,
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
    const opponent = model.career === null
      ? undefined
      : opponentSetup(model.career)
    const careerRival = model.career === null
      ? undefined
      : careerManager(model.career.round)
    const careerRecord = careerRival === undefined
      ? undefined
      : model.rivalry[careerRival]
    const quickRival = model.opponent === "Friend" || model.opponent === "Online"
      ? null
      : model.manager
    const quickRecord = quickRival === null ? undefined : model.rivalry[quickRival]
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
    return h.div.class("app").children(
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
            opponent !== undefined && careerRival !== undefined
          ? Game(h, {
            key: String(model.seed),
            props: {
              opponent: careerLevel(model.career),
              pace: model.career.pace,
              seed: model.seed,
              muted: model.muted,
              manager: careerRival,
              ...(careerRecord === undefined ? {} : { record: careerRecord }),
              career: {
                round: model.career.round,
                rounds: CAREER_ROUNDS,
                squad: model.career.squad,
                orders: model.career.orders,
                substitution: model.career.substitution,
                opponentSquad: opponent.squad,
                opponentOrders: opponent.orders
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
              ...(quickRival === null ? {} : { manager: quickRival }),
              ...(quickRecord === undefined ? {} : { record: quickRecord })
            },
            onEmit
          })
        : model.draft !== null && model.career !== null
        ? draftScreen(h, model.career, model.draft, model.rivalry)
        : model.over !== null
        ? overScreen(h, model.over)
        : setUp(h, model)
    )
  }
})
