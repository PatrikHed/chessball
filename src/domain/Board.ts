import { Schema } from "effect"

/**
 * The pitch is a 11 × 7 board. `x` runs goal to goal and `y` runs touchline
 * to touchline. Ivory defends `x = 0` and attacks `x = 10`; Ebony the reverse.
 * A goal mouth is three squares just off the board, at `x = -1` and `x = 11`.
 */
export const WIDTH = 11
export const HEIGHT = 7
export const CENTRE_X = 5
export const CENTRE_Y = 3
export const GOAL_ROWS: ReadonlyArray<number> = [2, 3, 4]

export const Tile = Schema.Struct({ x: Schema.Number, y: Schema.Number })
export type Tile = typeof Tile.Type

export const Side = Schema.Literals(["Ivory", "Ebony"])
export type Side = typeof Side.Type

export const opponent = (side: Side): Side =>
  side === "Ivory" ? "Ebony" : "Ivory"

/** The direction a side attacks in. */
export const forward = (side: Side): 1 | -1 => side === "Ivory" ? 1 : -1

/** The column of the goal a side shoots at, one square off the board. */
export const goalColumn = (side: Side): number => side === "Ivory" ? WIDTH : -1

/** The last column of the board a side attacks towards. */
export const lastColumn = (side: Side): number =>
  side === "Ivory" ? WIDTH - 1 : 0

/** How far up the pitch `x` is for a side: 0 on its own line, 1 on the far one. */
export const progress = (side: Side, x: number): number =>
  side === "Ivory" ? x / (WIDTH - 1) : 1 - x / (WIDTH - 1)

export const onBoard = (x: number, y: number): boolean =>
  x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT

export const indexOf = (tile: Tile): number => tile.y * WIDTH + tile.x

export const sameTile = (a: Tile, b: Tile): boolean => a.x === b.x && a.y === b.y

/** King's-move distance. */
export const distance = (a: Tile, b: Tile): number =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

/** Every square, row by row. */
export const tiles: ReadonlyArray<Tile> = Array.from(
  { length: WIDTH * HEIGHT },
  (_, index) => ({ x: index % WIDTH, y: Math.floor(index / WIDTH) })
)

/** Chess-style name of a square: `a7` is the corner to the left of Ivory's goal. */
export const tileName = ({ x, y }: Tile): string =>
  `${String.fromCharCode(97 + x)}${HEIGHT - y}`
