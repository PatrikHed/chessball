import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import {
  CENTRE_X,
  CENTRE_Y,
  distance,
  indexOf,
  onBoard,
  opponent,
  Side,
  Tile,
  tiles
} from "./Board.ts"
import { kickerOf, lineUp, Piece } from "./Piece.ts"

export const ORDERS_PER_TURN = 5
export const HALF_MINUTES = 45
export const PENALTY_KICKS = 5

export const PenaltyDirection = Schema.Literals(["Left", "Center", "Right"])
export type PenaltyDirection = typeof PenaltyDirection.Type

export const PenaltyKick = Schema.Struct({
  side: Side,
  shooter: Schema.String,
  keeper: Schema.String,
  shot: PenaltyDirection,
  save: PenaltyDirection,
  scored: Schema.Boolean
})
export type PenaltyKick = typeof PenaltyKick.Type

export const Shootout = Schema.Struct({
  kicks: Schema.Array(PenaltyKick),
  score: Schema.Struct({ Ivory: Schema.Number, Ebony: Schema.Number }),
  winner: Schema.NullOr(Side)
})
export type Shootout = typeof Shootout.Type

export const emptyShootout = (): Shootout => ({
  kicks: [],
  score: { Ivory: 0, Ebony: 0 },
  winner: null
})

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
  Penalties: {},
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
  /** Orders each side gets at the start of every turn. */
  orderLimits: Schema.Struct({ Ivory: Schema.Number, Ebony: Schema.Number }),
  /** Substitutions each side has left this match. */
  substitutionsLeft: Schema.Struct({
    Ivory: Schema.Number,
    Ebony: Schema.Number
  }),
  /** One tackle a turn: the referee is watching. */
  tackled: Schema.Boolean,
  minute: Schema.Number,
  half: Schema.Literals([1, 2]),
  pace: Pace,
  score: Schema.Struct({ Ivory: Schema.Number, Ebony: Schema.Number }),
  /** Who kicked off the match. The other side starts the second half. */
  firstKickOff: Side,
  status: Status,
  penalties: Shootout,
  /** State of the dice, so a match replays exactly from its seed. */
  seed: Schema.Number
})
export type Match = typeof Match.Type

/** Puts everyone back in formation with the ball at the kicking striker's feet. */
export const kickOff = (match: Match, side: Side): Match => {
  const taker = kickerOf(side)
  const roster = (["Ivory", "Ebony"] as const).flatMap((team) => {
    const current = match.pieces.filter((piece) => piece.side === team)
    return current.length > 0 ? current : lineUp(team)
  })
  const order = [
    ...roster.filter((piece) => piece.id === taker),
    ...roster.filter((piece) => piece.id !== taker)
  ]
  const taken = new Set<number>()
  const places = new Map<string, Tile>()
  for (const piece of order) {
    const wanted = piece.id === taker
      ? { x: CENTRE_X, y: CENTRE_Y }
      : piece.anchor
    let tile = wanted
    if (!onBoard(tile.x, tile.y) || taken.has(indexOf(tile))) {
      tile = [...tiles]
        .filter((candidate) => !taken.has(indexOf(candidate)))
        .sort((a, b) => distance(a, wanted) - distance(b, wanted))[0]!
    }
    taken.add(indexOf(tile))
    places.set(piece.id, tile)
  }
  return {
    ...match,
    pieces: roster.map((piece) => ({
      ...piece,
      ran: false,
      ranAgain: false,
      played: false,
      playedAgain: false,
      tackledExtra: false,
      captainUsed: false,
      downUntil: 0,
      tile: places.get(piece.id)!
    })),
    ball: Ball.Held({ by: taker }),
    side,
    orders: match.orderLimits[side],
    tackled: false,
    status: Status.Playing()
  }
}

export const newMatch = (options: {
  readonly seed: number
  readonly pace: Pace
  readonly firstKickOff?: Side
  readonly ivory?: ReadonlyArray<Piece>
  readonly ebony?: ReadonlyArray<Piece>
  readonly ivoryOrders?: number
  readonly ebonyOrders?: number
  readonly ivorySubstitutions?: number
}): Match => {
  const firstKickOff = options.firstKickOff ?? "Ivory"
  const orderLimits = {
    Ivory: options.ivoryOrders ?? ORDERS_PER_TURN,
    Ebony: options.ebonyOrders ?? ORDERS_PER_TURN
  }
  const substitutionsLeft = {
    Ivory: options.ivorySubstitutions ?? 0,
    Ebony: 0
  }
  return kickOff({
    pieces: [
      ...(options.ivory ?? lineUp("Ivory")).map((piece) => ({ ...piece })),
      ...(options.ebony ?? lineUp("Ebony")).map((piece) => ({ ...piece }))
    ],
    ball: Ball.Held({ by: kickerOf(firstKickOff) }),
    side: firstKickOff,
    turn: 0,
    orders: orderLimits[firstKickOff],
    orderLimits,
    substitutionsLeft,
    tackled: false,
    minute: 0,
    half: 1,
    pace: options.pace,
    score: { Ivory: 0, Ebony: 0 },
    firstKickOff,
    status: Status.Playing(),
    penalties: emptyShootout(),
    seed: options.seed
  }, firstKickOff)
}

export const secondHalf = (match: Match): Match =>
  kickOff({ ...match, half: 2 }, opponent(match.firstKickOff))

export const startPenalties = (match: Match): Match => ({
  ...match,
  side: match.firstKickOff,
  status: Status.Penalties(),
  penalties: emptyShootout()
})

const takersFor = (match: Match, side: Side): ReadonlyArray<string> => {
  const team = match.pieces.filter((piece) => piece.side === side)
  const striker = `${side}/striker`
  return [
    ...team.filter((piece) => piece.id === striker),
    ...team.filter((piece) => piece.id !== striker && piece.kind !== "King")
  ].map(({ id }) => id)
}

export const penaltyShooterId = (match: Match, side: Side): string => {
  const takers = takersFor(match, side)
  const taken = match.penalties.kicks.filter((kick) => kick.side === side).length
  return takers[taken % Math.max(1, takers.length)] ?? takers[0] ??
    `${side}/striker`
}

export const penaltyKeeperId = (match: Match, side: Side): string =>
  match.pieces.find((piece) => piece.side === side && piece.kind === "King")?.id ??
    `${side}/king`

export const shootoutWinner = (
  kicks: ReadonlyArray<PenaltyKick>,
  score: { readonly Ivory: number; readonly Ebony: number }
): Side | null => {
  const takenIvory = kicks.filter((kick) => kick.side === "Ivory").length
  const takenEbony = kicks.filter((kick) => kick.side === "Ebony").length
  if (takenIvory <= PENALTY_KICKS && takenEbony <= PENALTY_KICKS) {
    const remainingIvory = PENALTY_KICKS - takenIvory
    const remainingEbony = PENALTY_KICKS - takenEbony
    if (score.Ivory > score.Ebony + remainingEbony) return "Ivory"
    if (score.Ebony > score.Ivory + remainingIvory) return "Ebony"
    if (
      takenIvory === PENALTY_KICKS && takenEbony === PENALTY_KICKS &&
      score.Ivory !== score.Ebony
    ) return score.Ivory > score.Ebony ? "Ivory" : "Ebony"
    return null
  }
  if (takenIvory === takenEbony && score.Ivory !== score.Ebony) {
    return score.Ivory > score.Ebony ? "Ivory" : "Ebony"
  }
  return null
}

export const matchWinner = (match: Match): Side | null =>
  match.score.Ivory === match.score.Ebony
    ? match.penalties.winner
    : match.score.Ivory > match.score.Ebony
    ? "Ivory"
    : "Ebony"
