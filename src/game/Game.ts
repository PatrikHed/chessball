import { Component, Head } from "@effect/ui"
import { HtmlCommand, HtmlSubscription } from "@effect/ui/html"
import { Layer } from "effect"
import { HEIGHT, sameTile, WIDTH } from "../domain/Board.ts"
import { matchWinner } from "../domain/Match.ts"
import { canClear, canRally, isDown, pieceById, Step } from "../domain/Rules.ts"
import {
  type Direction,
  GameDef,
  GameEvents,
  GameMessage,
  PitchRef
} from "./GameDef.ts"
import { isKicking, WatchKick } from "./penalty.ts"
import { ChooseRivalOrder, RivalPlayer } from "./RivalPlayer.ts"
import { type Cue, cuesFor, PlaySounds, StopSounds } from "./sounds.ts"
import {
  advance,
  isRivalTurn,
  pieceAt,
  readyPieces,
  rivalPause,
  selectedPiece,
  startGame,
  targetAt,
  undo,
  viewer
} from "./state.ts"
import { effectiveAim } from "./targets.ts"
import { controls, scoreboard } from "./views/Bars.ts"
import { panel } from "./views/Panel.ts"
import { pitch } from "./views/Pitch.ts"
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
  const { opponent } = $.props
  return opponent !== "Friend" && isRivalTurn($.model, opponent)
    ? $.run(
      ChooseRivalOrder.make({
        match: $.model.match,
        level: opponent,
        pause: rivalPause($.model)
      })
    )
    : $.model
})

const sound = (cues: ReadonlyArray<Cue>) =>
  GameDef.update(($) =>
    $.props.muted || cues.length === 0
      ? $.model
      : $.run(PlaySounds.make({ cues }))
  )

const selectSound = sound([{ sound: "Select", at: 0 }])
const kickOffCues: ReadonlyArray<Cue> = [{ sound: "Whistle", at: 0 }]

const playing = (step: Step) =>
  GameDef.update(($) => {
    const { events, model } = advance($.model, step)
    return $.combine(
      ($) => $.set(model),
      sound(cuesFor({
        step,
        events,
        action: model.action,
        match: model.match,
        opponent: $.props.opponent
      })),
      askRival
    )
  })

/** Shows a penalty being taken. The match itself moves on in `KickSettled`. */
const takePenalty = (step: Step) =>
  GameDef.update(($) => {
    const { events, model } = advance($.model, step)
    const result = model.match.penalties.kicks.at(-1)
    return result === undefined ? $.model : $.combine(
      ($) => $.evolve({ kick: { step, result } }),
      sound(cuesFor({
        step,
        events,
        action: null,
        match: model.match,
        opponent: $.props.opponent
      }))
    ).run(WatchKick.make())
  })

/**
 * The player's choice of a square, from a click, a tap or Enter. It plays what
 * the selected piece can do there, or else selects the piece on it.
 */
const chooseTile = GameDef.update("ClickedTile", ($, { tile }) => {
  const { cursor, match, selected } = $.model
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
  if (dragging === null) return $.model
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
    const start = $.set(startGame({
      pace: $.props.pace,
      seed: $.props.seed,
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
    return $.props.muted ? start : start.run(PlaySounds.make({ cues: kickOffCues }))
  },

  update: {
    HoveredTile: hoverTile,
    LeftPitch: ($) => $.evolve({ cursor: null }),
    ClickedTile: chooseTile,
    PressedTile: ($, { tile }) => {
      const held = isRivalTurn($.model, $.props.opponent) ||
          $.model.match.status._tag !== "Playing" || $.model.substituting
        ? undefined
        : readyPieces($.model).find((piece) => sameTile(piece.tile, tile))
      return $.evolve({ dragging: held?.id ?? null })
    },
    ReleasedOnTile: releaseOnTile,
    CancelledDrag: ($) => $.evolve({ dragging: null }),
    PressedArrow: ($, { direction }) => {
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
    RequestedNextPiece: ($) => {
      if (isRivalTurn($.model, $.props.opponent)) return $.model
      if ($.model.substituting) return $.model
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
    PickedAim: ($, { aim }) => $.evolve({ aim }),
    PickedPenaltyDirection: ($, { direction }) => {
      const { match } = $.model
      if (
        match.status._tag !== "Penalties" || isKicking($.model)
      ) return $.model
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
      const { kick } = $.model
      return kick === null
        ? $.model
        : $.set({ ...advance($.model, kick.step).model, kick: null })
    },
    RequestedAimSwap: ($) => {
      const piece = selectedPiece($.model)
      return piece === undefined ? $.model : $.evolve({
        aim: effectiveAim($.model.match, piece, $.model.aim) === "Run"
          ? "Pass"
          : "Run"
      })
    },
    RequestedUndo: ($) =>
      $.model.past.length === 0
        ? $.model
        : $.combine(($) => $.set(undo($.model)), selectSound),
    RequestedEndTurn: ($) =>
      $.model.match.status._tag !== "Playing" ||
        isRivalTurn($.model, $.props.opponent)
        ? $.model
        : $.combine(playing(Step.EndTurn())),
    RequestedSubstitute: ($) => {
      const { match, substituting } = $.model
      if (
        isRivalTurn($.model, $.props.opponent) ||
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
      if (isRivalTurn($.model, $.props.opponent)) return $.model
      const piece = $.model.match.pieces.find((other) => other.id === id)
      if (
        piece === undefined || !canRally($.model.match, piece)
      ) return $.model
      return $.combine(playing(Step.Rally({ id })))
    },
    RequestedClear: ($, { id }) => {
      if (isRivalTurn($.model, $.props.opponent)) return $.model
      const piece = $.model.match.pieces.find((other) => other.id === id)
      if (
        piece === undefined || !canClear($.model.match, piece)
      ) return $.model
      return $.combine(playing(Step.Clear({ id, to: null })))
    },
    RequestedRestart: ($) => {
      const { match } = $.model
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
          return $.combine(
            ($) => $.set(startGame({ pace: match.pace, seed: match.seed })),
            sound(kickOffCues)
          ).run(focusPitch)
        case "Penalties":
          return $.model
        default:
          return $.combine(playing(Step.Resume())).run(focusPitch)
      }
    },
    ToggledSound: ($) =>
      $.emit(GameEvents.ToggledSound()).run(
        $.props.muted
          ? PlaySounds.make({ cues: [{ sound: "Select", at: 0 }] })
          : StopSounds.make()
      ),
    OpenedRules: ($) => $.evolve({ showRules: true }),
    ClosedRules: ($) => $.evolve({ showRules: false }),
    ClickedLeave: ($) => $.emit(GameEvents.Left()),
    ChoseRivalOrder: ($, { step }) => $.combine(playing(step)),
    CompletedFocusPitch: ($) => $.model
  },

  subscriptions: ({ model }) => [
    // A square hears a release on it first. These catch one anywhere else.
    model.dragging !== null &&
    HtmlSubscription.onDocument("pointerup", GameMessage.CancelledDrag()),
    model.dragging !== null &&
    HtmlSubscription.onDocument("pointercancel", GameMessage.CancelledDrag()),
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
      h.main.class("stage").children(
        h.div.class("field").children(pitch(h, model), controls(h, model)),
        panel(h, model)
      ),
      rulebook(h, model.showRules)
    )
})

export const Game = GameNoDeps.pipe(
  Component.provide(
    ChooseRivalOrder.layer.pipe(Layer.provide(RivalPlayer.layer))
  )
)
