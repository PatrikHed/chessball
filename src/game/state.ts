import { sameTile, type Side, type Tile } from "../domain/Board.ts"
import { type Match, newMatch, ORDERS_PER_TURN } from "../domain/Match.ts"
import type { Piece } from "../domain/Piece.ts"
import {
  holdsBall,
  type MatchEvent,
  pieceById,
  playSeeded,
  type Step
} from "../domain/Rules.ts"
import { describe } from "./commentary.ts"
import type {
  ActionOutcome,
  GameAction,
  GameModel,
  LogEntry,
  Opponent
} from "./GameDef.ts"
import { hasOrders, type Target, targetsFor, tileKey } from "./targets.ts"
import type { Pace } from "../domain/Match.ts"

const LOG_LENGTH = 40

export const startGame = (options: {
  readonly seed: number
  readonly pace: Pace
  readonly squad?: ReadonlyArray<Piece>
  readonly orders?: number
  readonly substitution?: boolean
  readonly opponentSquad?: ReadonlyArray<Piece>
  readonly opponentOrders?: number
}): GameModel => ({
  match: newMatch({
    seed: options.seed,
    pace: options.pace,
    ivoryOrders: ORDERS_PER_TURN + (options.orders ?? 0),
    ebonyOrders: ORDERS_PER_TURN + (options.opponentOrders ?? 0),
    ivorySubstitutions: options.substitution === true ? 1 : 0,
    ...(options.squad === undefined ? {} : { ivory: options.squad }),
    ...(options.opponentSquad === undefined
      ? {}
      : { ebony: options.opponentSquad })
  }),
  selected: null,
  cursor: null,
  aim: "Run",
  past: [],
  log: [],
  headline: null,
  action: null,
  showDanger: false,
  showRules: false,
  substituting: false,
  substituteFirst: null
})

/** Whether the side to move is played by the computer. */
export const isRivalTurn = (model: GameModel, rival: Opponent): boolean =>
  rival !== "Friend" && model.match.side === "Ebony" &&
  model.match.status._tag === "Playing"

/** The side whose view the board is drawn for: the one a person is playing. */
export const viewer = (model: GameModel, rival: Opponent): Side =>
  rival === "Friend" ? model.match.side : "Ivory"

export const selectedPiece = (model: GameModel): Piece | undefined =>
  model.selected === null ? undefined : pieceById(model.match, model.selected)

export const targetAt = (
  model: GameModel,
  tile: Tile | null
): Target | undefined => {
  const piece = selectedPiece(model)
  return piece === undefined || tile === null
    ? undefined
    : targetsFor(model.match, piece, model.aim).get(tileKey(tile))
}

export const pieceAt = (model: GameModel, tile: Tile): Piece | undefined =>
  model.match.pieces.find((piece) => sameTile(piece.tile, tile))

/** Pieces of the side to move that still have something to do. */
export const readyPieces = (model: GameModel): ReadonlyArray<Piece> =>
  model.match.pieces.filter((piece) =>
    piece.side === model.match.side && hasOrders(model.match, piece)
  )

const findEvent = <Tag extends MatchEvent["_tag"]>(
  events: ReadonlyArray<MatchEvent>,
  tag: Tag
): Extract<MatchEvent, { readonly _tag: Tag }> | undefined =>
  events.find((event) =>
    event._tag === tag
  ) as Extract<MatchEvent, { readonly _tag: Tag }> | undefined

const actionOf = (
  before: Match,
  after: Match,
  step: Step,
  events: ReadonlyArray<MatchEvent>,
  id: number
): GameAction | null => {
  if (step._tag === "Swap") {
    const first = pieceById(before, step.first)!
    const second = pieceById(before, step.second)!
    return {
      id,
      side: first.side,
      by: first.id,
      on: second.id,
      from: first.tile,
      to: second.tile,
      kind: "Swap",
      outcome: "Done"
    }
  }
  if (!("id" in step)) return null
  const actor = pieceById(before, step.id)
  if (actor === undefined) return null
  const base = { id, side: actor.side, by: actor.id, from: actor.tile }

  switch (step._tag) {
    case "Move":
      return { ...base, kind: "Move", on: null, to: step.to, outcome: "Done" }
    case "Pass": {
      const intercepted = findEvent(events, "Intercepted")
      if (intercepted !== undefined) {
        const defender = pieceById(after, intercepted.by)!
        return {
          ...base,
          kind: "Pass",
          on: defender.id,
          to: defender.tile,
          outcome: "Intercepted"
        }
      }
      const passed = findEvent(events, "Passed")
      const outcome: ActionOutcome = passed === undefined ? "Loose" : "Passed"
      return {
        ...base,
        kind: "Pass",
        on: passed?.to ?? null,
        to: step.to,
        outcome
      }
    }
    case "Clear": {
      const intercepted = findEvent(events, "Intercepted")
      if (intercepted !== undefined) {
        const defender = pieceById(after, intercepted.by)!
        return {
          ...base,
          kind: "Clear",
          on: defender.id,
          to: defender.tile,
          outcome: "Intercepted"
        }
      }
      const passed = findEvent(events, "Passed")
      if (passed !== undefined) {
        return {
          ...base,
          kind: "Clear",
          on: passed.to,
          to: step.to ?? actor.tile,
          outcome: "Passed"
        }
      }
      const cleared = findEvent(events, "Cleared")
      return {
        ...base,
        kind: "Clear",
        on: null,
        to: cleared?.tile ?? step.to ?? actor.tile,
        outcome: "Loose"
      }
    }
    case "Shoot": {
      if (findEvent(events, "Scored") !== undefined) {
        return {
          ...base,
          kind: "Shoot",
          on: null,
          to: step.target,
          outcome: "Scored"
        }
      }
      const saved = findEvent(events, "Saved")
      if (saved !== undefined) {
        const keeper = pieceById(after, saved.by)!
        return {
          ...base,
          kind: "Shoot",
          on: keeper.id,
          to: keeper.tile,
          outcome: "Saved"
        }
      }
      const blocked = findEvent(events, "Blocked")
      if (blocked !== undefined) {
        const blocker = pieceById(after, blocked.by)!
        return {
          ...base,
          kind: "Shoot",
          on: blocker.id,
          to: blocker.tile,
          outcome: "Blocked"
        }
      }
      return {
        ...base,
        kind: "Shoot",
        on: null,
        to: step.target,
        outcome: "Missed"
      }
    }
    case "Tackle": {
      const victim = pieceById(before, step.on)!
      const dodged = findEvent(events, "Dodged") !== undefined
      const tackled = findEvent(events, "Tackled")
      return {
        ...base,
        kind: "Tackle",
        on: victim.id,
        to: victim.tile,
        outcome: dodged ? "Dodged" : tackled?.stole ? "Stole" : "KnockedDown"
      }
    }
    default:
      return null
  }
}

/** Plays a step and moves everything the screen shows along with it. */
export const advance = (model: GameModel, step: Step): GameModel => {
  const before = model.match
  const { events, match, rolled } = playSeeded(before, step)
  let id = model.log[0]?.id ?? 0
  const said = events.flatMap((event): ReadonlyArray<LogEntry> => {
    const line = describe(match, event)
    return line === null
      ? []
      : [{ ...line, id: ++id, minute: before.minute, side: before.side }]
  })
  const sameTurn = match.turn === before.turn && match.status === before.status

  // After a pass the receiver is usually next. Otherwise stay on this piece
  // for as long as it has something left to do.
  const actor = "id" in step ? pieceById(match, step.id) : undefined
  const holder = match.pieces.find((piece) => holdsBall(match, piece))
  const next = !sameTurn || actor === undefined
    ? undefined
    : [step._tag === "Pass" ? holder : undefined, actor].find((piece) =>
      piece !== undefined && piece.side === match.side && hasOrders(match, piece)
    )

  return {
    ...model,
    match,
    selected: next?.id ?? null,
    aim: "Run",
    past: sameTurn && !rolled ? [...model.past, before] : [],
    log: [...said.toReversed(), ...model.log].slice(0, LOG_LENGTH),
    headline: said.findLast(({ tone }) => tone !== "plain") ??
      (events.some(({ _tag }) => _tag === "StartedTurn") ? model.headline : null),
    action: actionOf(
      before,
      match,
      step,
      events,
      (model.action?.id ?? 0) + 1
    ),
    substituting: sameTurn && step._tag !== "Swap"
      ? model.substituting
      : false,
    substituteFirst: sameTurn && step._tag !== "Swap"
      ? model.substituteFirst
      : null
  }
}

export const undo = (model: GameModel): GameModel => {
  const match = model.past.at(-1)
  return match === undefined ? model : {
    ...model,
    match,
    past: model.past.slice(0, -1),
    selected: null,
    aim: "Run",
    headline: null,
    action: null,
    substituting: false,
    substituteFirst: null
  }
}

/** How long the rival waits, so that a roll can be read before the next order. */
export const rivalPause = (model: GameModel): number =>
  model.headline === null ? 420 : 1300

