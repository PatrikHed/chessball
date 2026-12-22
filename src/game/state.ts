import { sameTile, type Side, type Tile } from "../domain/Board.ts"
import { newMatch, ORDERS_PER_TURN } from "../domain/Match.ts"
import type { Piece } from "../domain/Piece.ts"
import { holdsBall, pieceById, playSeeded, type Step } from "../domain/Rules.ts"
import { describe } from "./commentary.ts"
import type { GameModel, LogEntry, Opponent } from "./GameDef.ts"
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
    substituting: false,
    substituteFirst: null
  }
}

/** How long the rival waits, so that a roll can be read before the next order. */
export const rivalPause = (model: GameModel): number =>
  model.headline === null ? 420 : 1300

