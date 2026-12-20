import { Schema } from "effect"
import { HEIGHT, Side, Tile, WIDTH } from "./Board.ts"

export const Kind = Schema.Literals([
  "King",
  "Queen",
  "Rook",
  "Bishop",
  "Knight",
  "Pawn"
])
export type Kind = typeof Kind.Type

export const Stats = Schema.Struct({
  /** Keeps passes away from defenders who guard the lane. */
  pass: Schema.Number,
  shot: Schema.Number,
  /** Cuts out passes. For the King, it is also saves. */
  defence: Schema.Number
})
export type Stats = typeof Stats.Type

export const Piece = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  side: Side,
  kind: Kind,
  stats: Stats,
  tile: Tile,
  /** Each piece runs once and kicks once a turn, in either order. */
  ran: Schema.Boolean,
  /** Passed or shot this turn. */
  played: Schema.Boolean,
  /** Tackled: on the grass, guarding nothing, until this turn number. */
  downUntil: Schema.Number
})
export type Piece = typeof Piece.Type

export type Offset = readonly [dx: number, dy: number]

const ORTHOGONAL: ReadonlyArray<Offset> = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const DIAGONAL: ReadonlyArray<Offset> = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const ALL: ReadonlyArray<Offset> = [...ORTHOGONAL, ...DIAGONAL]
const LEAPS: ReadonlyArray<Offset> = [
  [1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]
]
const LONG_LEAPS: ReadonlyArray<Offset> = LEAPS.map(([x, y]) => [x * 2, y * 2])

/**
 * A pattern is either slides, which travel square by square and stop at the
 * first piece in the way, or leaps, which land directly.
 */
export type Pattern =
  | {
    readonly _tag: "Slide"
    readonly directions: ReadonlyArray<Offset>
    readonly range: number
  }
  | { readonly _tag: "Leap"; readonly offsets: ReadonlyArray<Offset> }

export interface Profile {
  readonly role: string
  readonly letter: string
  readonly stats: Stats
  readonly move: ReadonlyArray<Pattern>
  readonly kick: Pattern
  /** Squares it captures on. `forward` is +1; mirror it for Ebony. */
  readonly guard: ReadonlyArray<Offset>
  readonly summary: string
}

const slide = (directions: ReadonlyArray<Offset>, range: number): Pattern => ({
  _tag: "Slide",
  directions,
  range
})
const leap = (offsets: ReadonlyArray<Offset>): Pattern => ({
  _tag: "Leap",
  offsets
})

/** The eight squares around a piece, which everyone can pass to. */
export const AROUND: Pattern = slide(ALL, 1)

export const profiles: Record<Kind, Profile> = {
  King: {
    role: "Goalkeeper",
    letter: "K",
    stats: { pass: 6, shot: 2, defence: 8 },
    move: [slide(ALL, 1)],
    kick: slide(ALL, 6),
    guard: ALL,
    summary:
      "The only piece that can save a shot. One step at a time, so stand in the right place early."
  },
  Queen: {
    role: "Playmaker",
    letter: "Q",
    stats: { pass: 8, shot: 9, defence: 4 },
    move: [slide(ALL, 3)],
    kick: slide(ALL, 4),
    guard: ALL,
    summary: "Runs, passes and shoots on every line. The other side knows it too."
  },
  Rook: {
    role: "Centre-back",
    letter: "R",
    stats: { pass: 5, shot: 6, defence: 8 },
    move: [slide(ORTHOGONAL, 4)],
    kick: slide(ORTHOGONAL, 7),
    guard: ORTHOGONAL,
    summary: "Files and ranks only. The best at cutting out passes, with the longest straight ball."
  },
  Bishop: {
    role: "Winger",
    letter: "B",
    stats: { pass: 7, shot: 7, defence: 5 },
    move: [slide(DIAGONAL, 4)],
    kick: slide(DIAGONAL, 6),
    guard: DIAGONAL,
    summary:
      "Diagonals only, so it lives on one colour of grass. Cuts inside to shoot."
  },
  Knight: {
    role: "Dribbler",
    letter: "N",
    stats: { pass: 6, shot: 7, defence: 5 },
    move: [leap(LEAPS)],
    kick: leap([...LEAPS, ...LONG_LEAPS]),
    guard: LEAPS,
    summary:
      "Leaps over everyone, with or without the ball. Its lobs can't be cut out on the way."
  },
  Pawn: {
    role: "Striker",
    letter: "P",
    stats: { pass: 4, shot: 5, defence: 6 },
    move: [slide(ORTHOGONAL, 1), slide([[1, 0]], 2)],
    kick: slide(ALL, 3),
    guard: [[1, 1], [1, -1]],
    summary:
      "Tackles diagonally forward. Reach the far line and it is promoted to Queen."
  }
}

/**
 * The patterns a piece passes along: the squares it can walk to and the eight
 * around it. A Pawn passes like a Queen, since that is what it becomes.
 */
export const passPatternsOf = (kind: Kind): ReadonlyArray<Pattern> =>
  kind === "Pawn"
    ? [...profiles.Queen.move, AROUND]
    : [...profiles[kind].move, AROUND]

interface Recruit {
  readonly id: string
  readonly kind: Kind
  readonly tile: Tile
  readonly names: readonly [ivory: string, ebony: string]
}

/**
 * Eight a side. Each flank has a Bishop and a Knight: on the left the Bishop is
 * ahead, on a light square, and on the right it sits behind, on a dark one.
 */
const squad: ReadonlyArray<Recruit> = [
  { id: "king", kind: "King", tile: { x: 0, y: 5 }, names: ["Aldric", "Mordane"] },
  { id: "rook", kind: "Rook", tile: { x: 2, y: 5 }, names: ["Gareth", "Grimm"] },
  { id: "knight-l", kind: "Knight", tile: { x: 4, y: 2 }, names: ["Percival", "Dusk"] },
  { id: "bishop-l", kind: "Bishop", tile: { x: 6, y: 1 }, names: ["Linnet", "Corvin"] },
  { id: "bishop-r", kind: "Bishop", tile: { x: 4, y: 8 }, names: ["Osric", "Nyx"] },
  { id: "knight-r", kind: "Knight", tile: { x: 6, y: 9 }, names: ["Rhona", "Sable"] },
  { id: "queen", kind: "Queen", tile: { x: 4, y: 5 }, names: ["Isolde", "Vesper"] },
  { id: "striker", kind: "Pawn", tile: { x: 5, y: 5 }, names: ["Tam", "Coal"] }
]

/** Who takes a side's kick-off, from the centre spot. */
export const kickerOf = (side: Side): string => `${side}/striker`

/** The same set-up for both sides, turned half a circle for Ebony. */
export const turned = (side: Side, tile: Tile): Tile =>
  side === "Ivory"
    ? tile
    : { x: WIDTH - 1 - tile.x, y: HEIGHT - 1 - tile.y }

export const lineUp = (side: Side): ReadonlyArray<Piece> =>
  squad.map(({ id, kind, names, tile }) => ({
    id: `${side}/${id}`,
    name: names[side === "Ivory" ? 0 : 1],
    side,
    kind,
    stats: profiles[kind].stats,
    tile: turned(side, tile),
    ran: false,
    played: false,
    downUntil: 0
  }))

const anchors = new Map(
  (["Ivory", "Ebony"] as const).flatMap((side) =>
    lineUp(side).map((piece) => [piece.id, piece.tile] as const)
  )
)

/** Where a piece stands in its side's formation. */
export const anchorOf = (piece: Piece): Tile => anchors.get(piece.id) ?? piece.tile
