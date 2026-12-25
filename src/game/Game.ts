import { Command, Component, Head, Subscription } from "@effect/ui"
import { HtmlCommand, HtmlSubscription } from "@effect/ui/html"
import { Clock, Effect, Layer, Schema, Stream } from "effect"
import { HEIGHT, sameTile, WIDTH } from "../domain/Board.ts"
import type { ManagerId } from "../domain/Managers.ts"
import { type Match, matchWinner } from "../domain/Match.ts"
import {
  canClear,
  canRally,
  isDown,
  outcomesOf,
  pieceById,
  playSeeded,
  Step
} from "../domain/Rules.ts"
import { ClientMessage, restarter } from "../online/Protocol.ts"
import {
  type Direction,
  GameDef,
  GameEvents,
  GameMessage,
  PitchRef
} from "./GameDef.ts"
import { inviteLink } from "./invite.ts"
import { MatchLink, SendToRoom } from "./MatchLink.ts"
import { hear, startOnline } from "./online.ts"
import { isKicking, WatchKick } from "./penalty.ts"
import { ChooseRivalOrder, RivalPlayer } from "./RivalPlayer.ts"
import { type Cue, cuesFor, PlaySounds, StopSounds } from "./sounds.ts"
import {
  advance,
  follow,
  isLive,
  isRivalTurn,
  pieceAt,
  readyPieces,
  rivalPause,
  selectedPiece,
  settleKick,
  startGame,
  targetAt,
  undo,
  viewer
} from "./state.ts"
import { effectiveAim } from "./targets.ts"
import { controls, scoreboard } from "./views/Bars.ts"
import { matchIntro } from "./views/Intro.ts"
import { panel } from "./views/Panel.ts"
import { pitch } from "./views/Pitch.ts"
import { rivalDugout } from "./views/Rivalry.ts"
import { rulebook } from "./views/Rulebook.ts"

const offsets: Record<Direction, readonly [dx: number, dy: number]> = {
  Up: [0, -1],
  Down: [0, 1],
  Left: [-1, 0],
  Right: [1, 0]
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value))

const focusPitch = HtmlCommand.focus(
  PitchRef,
  () => GameMessage.CompletedFocusPitch(),
  { preventScroll: true }
)

/** Asks the computer for its next order, when the next order is its to give. */
const askRival = GameDef.update(($) => {
  const { manager, opponent } = $.props
  return opponent !== "Friend" && opponent !== "Online" &&
      isRivalTurn($.model, opponent)
    ? $.run(
      ChooseRivalOrder.make({
        match: $.model.match,
        level: opponent,
        manager: manager ?? null,
        pause: rivalPause($.model)
      })
    )
    : $.model
})

const rivalryEvent = (
  before: Match,
  after: Match,
  manager: ManagerId | undefined
): typeof GameEvents.Type | null => {
  if (
    manager === undefined || before.status._tag === "FullTime" ||
    after.status._tag !== "FullTime"
  ) return null
  return GameEvents.RivalrySettled({
    manager,
    won: matchWinner(after) === "Ivory",
    goalsFor: after.score.Ivory,
    goalsAgainst: after.score.Ebony
  })
}

const sound = (cues: ReadonlyArray<Cue>) =>
  GameDef.update(($) =>
    $.props.muted || cues.length === 0
      ? $.model
      : $.run(PlaySounds.make({ cues }))
  )

const selectSound = sound([{ sound: "Select", at: 0 }])
const kickOffCues: ReadonlyArray<Cue> = [{ sound: "Whistle", at: 0 }]

const sendToRoom = (message: ClientMessage) => SendToRoom.make({ message })

export const CopyLink = Command.make(
  "CopyLink",
  { args: { link: Schema.String } },
  ({ link }) =>
    Effect.tryPromise(() => navigator.clipboard.writeText(link)).pipe(
      Effect.match({
        onSuccess: () => GameMessage.SucceededCopyLink(),
        // The link is on screen, selected by a click, to be copied by hand.
        onFailure: () => Component.noop
      })
    )
)

export const Reload = Command.make(
  "Reload",
  {},
  () => Effect.sync(() => window.location.reload()).pipe(Effect.as(Component.noop))
)

/**
 * Asks the room to play a step. When no dice decide it, the outcome is certain
 * and shows at once. Otherwise the board waits for the room to roll.
 */
const askRoom = (step: Step) =>
  GameDef.update(($) => {
    const { match, online } = $.model
    if (
      online === null || online.status === null || online.pending !== null ||
      !isLive($.model)
    ) return $.evolve({ dragging: null })
    const [certain, another] = outcomesOf(match, step)
    const foreseen = certain !== undefined && another === undefined
    const model = foreseen
      ? follow($.model, step, { ...certain, rolled: false })
      : { ...$.model, dragging: null }
    return $.combine(
      ($) => $.set({ ...model, online: { ...online, pending: { foreseen } } }),
      foreseen
        ? sound(cuesFor({
          step,
          events: certain.events,
          action: model.action,
          match: model.match,
          opponent: $.props.opponent,
          side: online.side
        }))
        : ($) => $.model
    ).run(sendToRoom(ClientMessage.Order({ seq: online.status.seq, step })))
  })

const playing = (step: Step) =>
  GameDef.update(($) => {
    if ($.model.online !== null) return $.combine(askRoom(step))
    const before = $.model.match
    const { events, model } = advance($.model, step, $.props.manager)
    const settled = rivalryEvent(before, model.match, $.props.manager)
    const cues = cuesFor({
      step,
      events,
      action: model.action,
      match: model.match,
      opponent: $.props.opponent
    })
    return settled === null
      ? $.combine(($) => $.set(model), sound(cues), askRival)
      : $.combine(
        ($) => $.set(model),
        sound(cues),
        askRival,
        ($) => $.emit(settled)
      )
  })

/** Shows a penalty being taken. The match itself moves on in `KickSettled`. */
const takePenalty = (step: Step) =>
  GameDef.update(($) => {
    const played = playSeeded($.model.match, step)
    const result = played.match.penalties.kicks.at(-1)
    return result === undefined ? $.model : $.combine(
      ($) => $.evolve({ kick: { step, result, played } }),
      sound(cuesFor({
        step,
        events: played.events,
        action: null,
        match: played.match,
        opponent: $.props.opponent
      }))
    ).run(WatchKick.make())
  })

const receivedUpdate = GameDef.update("ReceivedUpdate", ($, { at, update }) => {
  const { online } = $.model
  if (online === null) return $.model
  const { kickedOff, model, shown } = hear($.model, online, update, at)
  const { phase, result } = update.status
  // A match can end off the board, and then no whistle says so.
  const forfeited = online.status?.phase === "Playing" && phase === "Over" &&
    result !== null && result.reason !== "Played"
  const step = $.combine(
    ($) => $.set(model),
    kickedOff
      ? sound(kickOffCues)
      : forfeited
      ? sound([{ sound: result.winner === online.side ? "Win" : "Lose", at: 0 }])
      : shown !== null
      ? sound(cuesFor({
        ...shown,
        action: model.kick === null ? model.action : null,
        match: update.match,
        opponent: $.props.opponent,
        side: online.side
      }))
      : ($) => $.model
  )
  return shown?.step._tag === "Penalty" ? step.run(WatchKick.make()) : step
})

/**
 * The player's choice of a square, from a click, a tap or Enter. It plays what
 * the selected piece can do there, or else selects the piece on it.
 */
const chooseTile = GameDef.update("ClickedTile", ($, { tile }) => {
  const { cursor, match, selected } = $.model
  if ($.model.briefing || $.model.intro) return $.model
  if (match.status._tag !== "Playing") return $.evolve({ cursor: tile })

  const piece = pieceAt($.model, tile)
  const foe = piece !== undefined &&
      piece.side !== viewer($.model, $.props.opponent)
    ? piece
    : undefined

  if (isRivalTurn($.model, $.props.opponent)) {
    return $.evolve({
      cursor: tile,
      inspected: foe === undefined
        ? null
        : $.model.inspected === foe.id
        ? null
        : foe.id
    })
  }

  if ($.model.substituting) {
    const piece = pieceAt($.model, tile)
    if (
      piece === undefined || piece.side !== match.side || isDown(match, piece)
    ) return $.evolve({ cursor: tile })
    const first = $.model.substituteFirst
    if (first === null) {
      return $.evolve({
        cursor: tile,
        substituteFirst: piece.id,
        selected: null,
        aim: "Run"
      })
    }
    if (first === piece.id) {
      return $.evolve({ cursor: tile, substituteFirst: null })
    }
    return $.combine(playing(Step.Swap({ first, second: piece.id })))
  }

  const target = targetAt($.model, tile)
  if (target !== undefined) {
    // A tap has no hover before it, so the first one on a risky square shows
    // the odds and the second one takes them.
    const seen = cursor !== null && sameTile(cursor, tile)
    return target.chance === 100 || seen
      ? $.combine(playing(target.step))
      : $.evolve({ cursor: tile })
  }
  const ready = piece !== undefined && piece.id !== selected &&
    readyPieces($.model).some(({ id }) => id === piece.id)
  if (foe !== undefined) {
    return $.evolve({
      cursor: tile,
      selected: null,
      inspected: $.model.inspected === foe.id ? null : foe.id,
      aim: "Run"
    })
  }
  return $.combine(
    ($) =>
      $.evolve({
        cursor: tile,
        selected: ready ? piece.id : null,
        inspected: null,
        aim: "Run"
      }),
    ready ? selectSound : ($) => $.model
  )
})

/**
 * Moves the cursor. A held piece that leaves its square is being dragged, not
 * clicked, so it is selected and its squares light up.
 */
const hoverTile = GameDef.update("HoveredTile", ($, { tile }) => {
  const { dragging, match, selected } = $.model
  if ($.model.intro || $.model.briefing) return $.model
  const held = dragging === null ? undefined : pieceById(match, dragging)
  return held === undefined || held.id === selected || sameTile(held.tile, tile)
    ? $.evolve({ cursor: tile })
    : $.combine(
      ($) => $.evolve({ cursor: tile, selected: held.id, inspected: null, aim: "Run" }),
      selectSound
    )
})

/** Lets go of a held piece. On its own square that was a click, which follows. */
const releaseOnTile = GameDef.update("ReleasedOnTile", ($, { tile }) => {
  const { dragging, match } = $.model
  if (dragging === null || $.model.intro || $.model.briefing) return $.model
  const held = pieceById(match, dragging)
  // The odds were on show all through the drag, so letting go takes them.
  const target = held === undefined || sameTile(held.tile, tile)
    ? undefined
    : targetAt($.model, tile)
  return target === undefined
    ? $.evolve({ dragging: null })
    : $.combine(playing(target.step))
})

/** The game without its rival, so that a test can provide a scripted one. */
export const GameNoDeps = GameDef.make({
  init: ($) => {
    if ($.props.seat !== undefined) {
      return $.set(startOnline($.props.seat)).run(focusPitch)
    }
    const broadcast = $.props.broadcast === true
    const start = $.set(startGame({
      pace: $.props.pace,
      seed: $.props.seed,
      broadcast,
      briefing: $.props.manager !== undefined && $.props.career === undefined,
      ...($.props.career === undefined
        ? {}
        : {
          squad: $.props.career.squad,
          orders: $.props.career.orders,
          substitution: $.props.career.substitution,
          opponentSquad: $.props.career.opponentSquad,
          opponentOrders: $.props.career.opponentOrders
        })
    })).run(focusPitch)
    return $.props.muted || broadcast
      ? start
      : start.run(PlaySounds.make({ cues: kickOffCues }))
  },

  update: {
    HoveredTile: hoverTile,
    LeftPitch: ($) => $.evolve({ cursor: null }),
    ClickedTile: chooseTile,
    PressedTile: ($, { tile }) => {
      const held = $.model.intro || $.model.briefing ||
          isRivalTurn($.model, $.props.opponent) ||
          $.model.match.status._tag !== "Playing" || $.model.substituting
        ? undefined
        : readyPieces($.model).find((piece) => sameTile(piece.tile, tile))
      return $.evolve({ dragging: held?.id ?? null })
    },
    ReleasedOnTile: releaseOnTile,
    CancelledDrag: ($) => $.evolve({ dragging: null }),
    PressedArrow: ($, { direction }) => {
      if ($.model.intro) return $.model
      const [dx, dy] = offsets[direction]
      const from = $.model.cursor ?? selectedPiece($.model)?.tile ??
        { x: Math.floor(WIDTH / 2), y: Math.floor(HEIGHT / 2) }
      return $.evolve({
        cursor: {
          x: clamp(from.x + dx, -1, WIDTH),
          y: clamp(from.y + dy, 0, HEIGHT - 1)
        }
      })
    },
    PressedEscape: ($) =>
      $.evolve({
        selected: null,
        inspected: null,
        dragging: null,
        aim: "Run",
        substituting: false,
        substituteFirst: null
      }),
    StartedMatch: ($) =>
      !$.model.intro
        ? $.model
        : $.combine(
          ($) => $.evolve({ intro: false }),
          sound(kickOffCues)
        ).run(focusPitch),
    RequestedNextPiece: ($) => {
      if ($.model.intro || isRivalTurn($.model, $.props.opponent)) return $.model
      if ($.model.substituting || $.model.briefing) return $.model
      const ready = readyPieces($.model)
      const current = ready.findIndex(({ id }) => id === $.model.selected)
      const next = ready[(current + 1) % ready.length]
      return next === undefined
        ? $.model
        : $.combine(
          ($) =>
            $.evolve({
              selected: next.id,
              inspected: null,
              cursor: next.tile,
              aim: "Run"
            }),
          selectSound
        ).run(focusPitch)
    },
    PickedAim: ($, { aim }) =>
      $.model.intro || $.model.briefing ? $.model : $.evolve({ aim }),
    PickedPenaltyDirection: ($, { direction }) => {
      const { match } = $.model
      if (
        match.status._tag !== "Penalties" || isKicking($.model)
      ) return $.model
      const { online } = $.model
      if (online !== null) {
        const { status } = online
        return status === null || status.pick !== null || !isLive($.model)
          ? $.model
          : $.evolve({
            online: { ...online, status: { ...status, pick: direction } }
          }).run(sendToRoom(
            ClientMessage.PickPenalty({ seq: status.seq, direction })
          ))
      }
      const shoots = $.props.opponent === "Friend" || match.side === "Ivory"
      return $.combine(takePenalty(
        Step.Penalty(
          shoots
            ? { shot: direction, save: null }
            : { shot: null, save: direction }
        )
      ))
    },
    KickSettled: ($) => {
      const before = $.model.match
      const model = settleKick($.model, $.props.manager)
      const settled = rivalryEvent(before, model.match, $.props.manager)
      return settled === null
        ? $.set(model)
        : $.combine(($) => $.set(model), ($) => $.emit(settled))
    },
    RequestedAimSwap: ($) => {
      if ($.model.intro) return $.model
      const piece = selectedPiece($.model)
      return piece === undefined || $.model.briefing ? $.model : $.evolve({
        aim: effectiveAim($.model.match, piece, $.model.aim) === "Run"
          ? "Pass"
          : "Run"
      })
    },
    RequestedUndo: ($) => {
      if ($.model.intro) return $.model
      const { online } = $.model
      if ($.model.briefing) return $.model
      if (online !== null) {
        return online.status?.canUndo !== true || online.pending !== null ||
            !isLive($.model)
          ? $.model
          : $.combine(
            ($) => $.evolve({ online: { ...online, pending: { foreseen: false } } }),
            selectSound
          ).run(sendToRoom(ClientMessage.Undo({ seq: online.status.seq })))
      }
      return $.model.past.length === 0
        ? $.model
        : $.combine(($) => $.set(undo($.model)), selectSound)
    },
    RequestedEndTurn: ($) =>
      $.model.intro || $.model.match.status._tag !== "Playing" ||
        $.model.briefing ||
        isRivalTurn($.model, $.props.opponent)
        ? $.model
        : $.combine(playing(Step.EndTurn())),
    RequestedSubstitute: ($) => {
      const { match, substituting } = $.model
      if (
        $.model.intro || isRivalTurn($.model, $.props.opponent) ||
        $.model.briefing ||
        match.status._tag !== "Playing" ||
        match.substitutionsLeft[match.side] <= 0
      ) return $.model
      return $.evolve({
        substituting: !substituting,
        substituteFirst: null,
        selected: null,
        inspected: null,
        aim: "Run"
      })
    },
    RequestedRally: ($, { id }) => {
      if (
        $.model.intro || isRivalTurn($.model, $.props.opponent) ||
        $.model.briefing
      ) return $.model
      const piece = $.model.match.pieces.find((other) => other.id === id)
      if (
        piece === undefined || !canRally($.model.match, piece)
      ) return $.model
      return $.combine(playing(Step.Rally({ id })))
    },
    RequestedClear: ($, { id }) => {
      if (
        $.model.intro || isRivalTurn($.model, $.props.opponent) ||
        $.model.briefing
      ) return $.model
      const piece = $.model.match.pieces.find((other) => other.id === id)
      if (
        piece === undefined || !canClear($.model.match, piece)
      ) return $.model
      return $.combine(playing(Step.Clear({ id, to: null })))
    },
    RequestedRestart: ($) => {
      const { match, online } = $.model
      if (online !== null) {
        const { status } = online
        if (status?.phase === "Over") {
          return status.wantsRematch || !online.connected ? $.model : $.evolve({
            online: { ...online, status: { ...status, wantsRematch: true } }
          }).run(sendToRoom(ClientMessage.Rematch()))
        }
        return restarter(match) === online.side
          ? $.combine(playing(Step.Resume())).run(focusPitch)
          : $.model
      }
      switch (match.status._tag) {
        case "Playing":
          return $.model
        case "FullTime":
          if ($.props.career !== undefined) {
            return $.emit(GameEvents.CareerFinished({
              won: matchWinner(match) === "Ivory",
              tallies: $.model.book.tallies
            }))
          }
          // The dice have moved on since the last match began, so this is a new one.
          const next = startGame({
            pace: match.pace,
            seed: match.seed,
            broadcast: $.props.broadcast === true,
            briefing: $.props.manager !== undefined && $.props.career === undefined
          })
          return $.combine(
            ($) => $.set(next),
            next.intro ? ($) => $.model : sound(kickOffCues)
          ).run(focusPitch)
        case "Penalties":
          return $.model
        default:
          return $.combine(playing(Step.Resume())).run(focusPitch)
      }
    },
    DismissedBriefing: ($) =>
      $.model.briefing ? $.evolve({ briefing: false }) : $.model,
    ToggledSound: ($) =>
      $.emit(GameEvents.ToggledSound()).run(
        $.props.muted
          ? PlaySounds.make({ cues: [{ sound: "Select", at: 0 }] })
          : StopSounds.make()
      ),
    OpenedRules: ($) => $.evolve({ showRules: true }),
    ClosedRules: ($) => $.evolve({ showRules: false }),
    ClickedLeave: ($) => {
      const { online } = $.model
      // Another tab has the match now, and leaving it isn't up to this one.
      if (online?.refused === "Replaced") return $.model
      if (online === null || !online.connected) return $.emit(GameEvents.Left())
      return online.status?.phase === "Playing"
        ? $.evolve({ online: { ...online, leaving: true } })
        : online.status?.phase === "Waiting"
        // The room closes, which `RefusedByRoom` hears.
        ? $.evolve({ online: { ...online, leaving: true } })
          .run(sendToRoom(ClientMessage.Resign()))
        : $.emit(GameEvents.Left())
    },
    ClickedResign: ($) => {
      const { online } = $.model
      return online === null
        ? $.model
        : $.evolve({ online: { ...online, leaving: false } })
          .run(sendToRoom(ClientMessage.Resign()))
    },
    ClickedPlayOn: ($) => {
      const { online } = $.model
      return online === null
        ? $.model
        : $.evolve({ online: { ...online, leaving: false } }).run(focusPitch)
    },
    ClickedCopyLink: ($) =>
      $.model.online === null
        ? $.model
        : $.run(CopyLink.make({ link: inviteLink($.model.online.code) })),
    SucceededCopyLink: ($) =>
      $.model.online === null
        ? $.model
        : $.evolve({ online: { ...$.model.online, copied: true } }),
    ClickedReload: ($) => $.run(Reload.make()),
    ReceivedUpdate: receivedUpdate,
    LostRoom: ($) =>
      $.model.online === null
        ? $.model
        : $.evolve({ online: { ...$.model.online, connected: false } }),
    RefusedByRoom: ($, { reason }) => {
      const { online } = $.model
      if (online === null) return $.model
      return online.leaving && reason === "Gone"
        ? $.emit(GameEvents.Left())
        : $.evolve({ online: { ...online, connected: false, refused: reason } })
    },
    Ticked: ($, { now }) =>
      $.model.online === null
        ? $.model
        : $.evolve({ online: { ...$.model.online, now } }),
    ChoseRivalOrder: ($, { step }) => $.combine(playing(step)),
    CompletedFocusPitch: ($) => $.model
  },

  subscriptions: ({ model, props }) => [
    props.seat !== undefined &&
    Subscription.make(
      "room",
      [props.seat.code, props.seat.token],
      ([code, token]) =>
        Stream.unwrap(Effect.map(MatchLink, (link) => link.open({ code, token })))
    ),
    (model.online?.deadline ?? model.online?.awayUntil ?? null) !== null &&
    Subscription.make(
      "clock",
      Stream.tick("1 second").pipe(
        Stream.mapEffect(() => Clock.currentTimeMillis),
        Stream.map((now) => GameMessage.Ticked({ now }))
      )
    ),
    // A square hears a release on it first. These catch one anywhere else.
    model.dragging !== null &&
    HtmlSubscription.onDocument("pointerup", GameMessage.CancelledDrag()),
    model.dragging !== null &&
    HtmlSubscription.onDocument("pointercancel", GameMessage.CancelledDrag()),
    !model.intro &&
    HtmlSubscription.shortcuts([
      { key: "Escape", message: GameMessage.PressedEscape() },
      { key: "n", message: GameMessage.RequestedNextPiece() },
      { key: "p", message: GameMessage.RequestedAimSwap() },
      { key: "u", message: GameMessage.RequestedUndo() },
      { key: "e", message: GameMessage.RequestedEndTurn() },
      { key: "m", message: GameMessage.ToggledSound() },
      { key: "?", message: GameMessage.OpenedRules() }
    ])
  ],

  head: ({ model }) => [
    Head.title(
      `Ivory ${model.match.score.Ivory} – ${model.match.score.Ebony} Ebony · Chess Ball`
    )
  ],

  view: (h, model) =>
    h.div.class("game").children(
      scoreboard(h, model),
      rivalDugout(h, model),
      h.main.class("stage").children(
        h.div.class("field").children(
          pitch(h, model),
          controls(h, model),
          matchIntro(h, model)
        ),
        panel(h, model)
      ),
      rulebook(h, model.showRules)
    )
})

export const Game = GameNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ChooseRivalOrder.layer.pipe(Layer.provide(RivalPlayer.layer)),
      SendToRoom.layer.pipe(Layer.provideMerge(MatchLink.layer))
    )
  )
)
