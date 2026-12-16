import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import { CENTRE_X, CENTRE_Y, opponent, Side, Tile } from "./Board.ts"
import { kickerOf, lineUp, Piece } from "./Piece.ts"

export const ORDERS_PER_TURN = 5
export const HALF_MINUTES = 45

/** Time controls: how many minutes of the ninety each turn uses up. */
export const Pace = Schema.Literals(["Blitz", "Rapid", "Classical"])
export type Pace = typeof Pace.Type
export const minutesPerTurn: Record<Pace, number> = {
  Blitz: 5,
  Rapid: 3,
  Classical: 2
}

/** The ball is at a piece's feet, or loose on a square. */
export const Ball = UiSchema.TaggedEnum({
  Held: { by: Schema.String },
  Loose: { tile: Tile },
  InNet: { tile: Tile }
})
export type Ball = typeof Ball.Type

export const Status = UiSchema.TaggedEnum({
  Playing: {},
  /** A goal went in, and the ball goes back to the centre spot next. */
  Scored: { side: Side, by: Schema.String },
  HalfTime: {},
  FullTime: {}
})
export type Status = typeof Status.Type

export const Match = Schema.Struct({
  pieces: Schema.Array(Piece),
  ball: Ball,
  side: Side,
  /** Counts both sides' turns, from 0. */
  turn: Schema.Number,
  /** Runs, kicks and tackles left this turn. */
  orders: Schema.Number,
  /** One tackle a turn: the referee is watching. */
  tackled: Schema.Boolean,
  minute: Schema.Number,
  half: Schema.Literals([1, 2]),
  pace: Pace,
  score: Schema.Struct({ Ivory: Schema.Number, Ebony: Schema.Number }),
  /** Who kicked off the match. The other side starts the second half. */
  firstKickOff: Side,
  status: Status,
  /** State of the dice, so a match replays exactly from its seed. */
  seed: Schema.Number
})
export type Match = typeof Match.Type

/** Puts everyone back in formation with the ball at the kicking striker's feet. */
export const kickOff = (match: Match, side: Side): Match => {
  const taker = kickerOf(side)
  return {
    ...match,
    pieces: (["Ivory", "Ebony"] as const).flatMap((team) =>
      lineUp(team).map((piece) => ({
        ...piece,
        // A promotion lasts the whole match.
        ...promotedLook(match, piece.id),
        tile: piece.id === taker ? { x: CENTRE_X, y: CENTRE_Y } : piece.tile
      }))
    ),
    ball: Ball.Held({ by: taker }),
    side,
    orders: ORDERS_PER_TURN,
    tackled: false,
    status: Status.Playing()
  }
}

const promotedLook = (match: Match, id: string): Partial<Piece> => {
  const piece = match.pieces.find((piece) => piece.id === id)
  return piece === undefined ? {} : { kind: piece.kind, stats: piece.stats }
}

export const newMatch = (options: {
  readonly seed: number
  readonly pace: Pace
  readonly firstKickOff?: Side
}): Match => {
  const firstKickOff = options.firstKickOff ?? "Ivory"
  return kickOff({
    pieces: [],
    ball: Ball.Held({ by: kickerOf(firstKickOff) }),
    side: firstKickOff,
    turn: 0,
    orders: ORDERS_PER_TURN,
    tackled: false,
    minute: 0,
    half: 1,
    pace: options.pace,
    score: { Ivory: 0, Ebony: 0 },
    firstKickOff,
    status: Status.Playing(),
    seed: options.seed
  }, firstKickOff)
}

export const secondHalf = (match: Match): Match =>
  kickOff({ ...match, half: 2 }, opponent(match.firstKickOff))
