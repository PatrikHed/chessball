import type { Tile } from "../domain/Board.ts"
import type { Match } from "../domain/Match.ts"
import type { Piece } from "../domain/Piece.ts"
import {
  canPlay,
  canRun,
  chanceOf,
  gridOf,
  holdsBall,
  kicksFor,
  movesFor,
  shotLinesFor,
  Step,
  tackleTarget
} from "../domain/Rules.ts"

/** What an empty square means for a piece on the ball: run there, or pass there. */
export type Aim = "Run" | "Pass"

export type TargetKind = "run" | "pass" | "shoot" | "tackle"

export interface Target {
  readonly kind: TargetKind
  readonly step: Step
  readonly tile: Tile
  readonly chance: number
}

export type Targets = ReadonlyMap<string, Target>

export const tileKey = ({ x, y }: Tile): string => `${x},${y}`

/** Passing into space needs the squares that running would also use. */
export const effectiveAim = (match: Match, piece: Piece, aim: Aim): Aim =>
  !holdsBall(match, piece) || !canPlay(match, piece)
    ? "Run"
    : canRun(match, piece)
    ? aim
    : "Pass"

/** Every square a piece can be sent to or play at, and what happens there. */
export const targetsFor = (match: Match, piece: Piece, aim: Aim): Targets => {
  const targets = new Map<string, Target>()
  const add = (kind: TargetKind, tile: Tile, step: Step, certain = false) =>
    targets.set(tileKey(tile), {
      kind,
      step,
      tile,
      chance: certain ? 100 : chanceOf(match, step)
    })
  const grid = gridOf(match)
  const { id } = piece
  const mode = effectiveAim(match, piece, aim)

  if (canRun(match, piece) && mode === "Run") {
    for (const to of movesFor(match, grid, piece)) {
      add("run", to, Step.Move({ id, to }), true)
    }
  }
  if (!canPlay(match, piece)) return targets
  if (holdsBall(match, piece)) {
    for (const kick of kicksFor(match, grid, piece)) {
      // Teammates can always be passed to, since nobody can run onto them.
      if (kick.receiver !== undefined || mode === "Pass") {
        add("pass", kick.tile, Step.Pass({ id, to: kick.tile }))
      }
    }
    for (const { target } of shotLinesFor(grid, piece)) {
      add("shoot", target, Step.Shoot({ id, target }))
    }
  }
  const carrier = tackleTarget(match, piece)
  if (carrier !== undefined && !match.tackled) {
    add("tackle", carrier.tile, Step.Tackle({ id }), true)
  }
  return targets
}

/** Whether a piece still has anything to do this turn. */
export const hasOrders = (match: Match, piece: Piece): boolean =>
  canRun(match, piece)
    ? targetsFor(match, piece, "Run").size > 0
    : targetsFor(match, piece, "Pass").size > 0
