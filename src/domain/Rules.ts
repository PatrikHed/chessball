import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import {
  distance,
  forward,
  GOAL_ROWS,
  goalColumn,
  indexOf,
  lastColumn,
  onBoard,
  opponent,
  sameTile,
  Side,
  Tile,
  tiles
} from "./Board.ts"
import {
  Ball,
  HALF_MINUTES,
  kickOff,
  type Match,
  minutesPerTurn,
  ORDERS_PER_TURN,
  secondHalf,
  Status
} from "./Match.ts"
import {
  type Offset,
  type Pattern,
  type Piece,
  profiles,
  SHORT_PASS
} from "./Piece.ts"

// ---------------------------------------------------------------------------
// Reading the board
// ---------------------------------------------------------------------------

export type Grid = ReadonlyArray<Piece | undefined>

export const gridOf = (match: Match): Grid => {
  const grid = new Array<Piece | undefined>(tiles.length)
  for (const piece of match.pieces) grid[indexOf(piece.tile)] = piece
  return grid
}

export const pieceById = (match: Match, id: string): Piece | undefined =>
  match.pieces.find((piece) => piece.id === id)

export const carrierOf = (match: Match): Piece | undefined =>
  match.ball._tag === "Held" ? pieceById(match, match.ball.by) : undefined

export const holdsBall = (match: Match, piece: Piece): boolean =>
  match.ball._tag === "Held" && match.ball.by === piece.id

export const ballTile = (match: Match): Tile =>
  match.ball._tag === "Held"
    ? pieceById(match, match.ball.by)!.tile
    : match.ball.tile

export const isDown = (match: Match, piece: Piece): boolean =>
  match.turn < piece.downUntil

const canTakeOrder = (match: Match, piece: Piece): boolean =>
  match.status._tag === "Playing" && match.orders > 0 &&
  piece.side === match.side && !isDown(match, piece)

export const canRun = (match: Match, piece: Piece): boolean =>
  canTakeOrder(match, piece) && !piece.ran

/** Can still kick or tackle, if there is anything to kick or tackle. */
export const canPlay = (match: Match, piece: Piece): boolean =>
  canTakeOrder(match, piece) && !piece.played

const mirrored = (side: Side, [dx, dy]: Offset): Offset => [
  dx * forward(side),
  dy
]

/** The squares a piece captures on: where it tackles, and the lanes it cuts. */
export const guardedBy = (piece: Piece): ReadonlyArray<Tile> => {
  const out: Array<Tile> = []
  for (const offset of profiles[piece.kind].guard) {
    const [dx, dy] = mirrored(piece.side, offset)
    const x = piece.tile.x + dx
    const y = piece.tile.y + dy
    if (onBoard(x, y)) out.push({ x, y })
  }
  return out
}

export const guards = (piece: Piece, tile: Tile): boolean => {
  const dx = (tile.x - piece.tile.x) * forward(piece.side)
  const dy = tile.y - piece.tile.y
  return profiles[piece.kind].guard.some(([x, y]) => x === dx && y === dy)
}

interface Reach {
  readonly tile: Tile
  /** Squares crossed on the way there, without either end. Empty for a leap. */
  readonly path: ReadonlyArray<Tile>
}

/**
 * Every square a pattern reaches, including the first occupied one on each
 * line. A slide stops there; what may be done with that piece is the caller's
 * business.
 */
const reach = (
  grid: Grid,
  piece: Piece,
  pattern: Pattern,
  shorter: number
): ReadonlyArray<Reach> => {
  const out: Array<Reach> = []
  const { x: fromX, y: fromY } = piece.tile
  if (pattern._tag === "Leap") {
    for (const offset of pattern.offsets) {
      const [dx, dy] = mirrored(piece.side, offset)
      if (onBoard(fromX + dx, fromY + dy)) {
        out.push({ tile: { x: fromX + dx, y: fromY + dy }, path: [] })
      }
    }
    return out
  }
  const range = Math.max(1, pattern.range - shorter)
  for (const direction of pattern.directions) {
    const [dx, dy] = mirrored(piece.side, direction)
    const path: Array<Tile> = []
    for (let step = 1; step <= range; step++) {
      const tile = { x: fromX + dx * step, y: fromY + dy * step }
      if (!onBoard(tile.x, tile.y)) break
      out.push({ tile, path: path.slice() })
      if (grid[indexOf(tile)] !== undefined) break
      path.push(tile)
    }
  }
  return out
}

const uniqueByTile = <A extends { readonly tile: Tile }>(
  items: ReadonlyArray<A>
): ReadonlyArray<A> => {
  const seen = new Set<number>()
  return items.filter(({ tile }) => {
    const index = indexOf(tile)
    if (seen.has(index)) return false
    seen.add(index)
    return true
  })
}

const moveReach = (match: Match, grid: Grid, piece: Piece) =>
  // Running with the ball costs a step.
  profiles[piece.kind].move.flatMap((pattern) =>
    reach(grid, piece, pattern, holdsBall(match, piece) ? 1 : 0)
  )

/** Empty squares a piece can run to. */
export const movesFor = (
  match: Match,
  grid: Grid,
  piece: Piece
): ReadonlyArray<Tile> =>
  uniqueByTile(
    moveReach(match, grid, piece).filter(({ tile }) =>
      grid[indexOf(tile)] === undefined
    )
  ).map(({ tile }) => tile)

export interface Kick {
  readonly tile: Tile
  readonly path: ReadonlyArray<Tile>
  readonly receiver: Piece | undefined
}

/**
 * Teammates and empty squares a piece could play the ball to: anyone can play
 * it short, and each piece has its own long ball. There are no
 * back-passes: a King gets the ball from a save or by fetching it.
 */
export const kicksFor = (
  match: Match,
  grid: Grid,
  piece: Piece
): ReadonlyArray<Kick> =>
  // The long ball first: where both reach a square, a leap beats a lane.
  uniqueByTile([
    ...reach(grid, piece, profiles[piece.kind].kick, 0),
    ...reach(grid, piece, SHORT_PASS, 0)
  ]).flatMap(({ path, tile }) => {
    const receiver = grid[indexOf(tile)]
    return receiver !== undefined &&
        (receiver.side !== piece.side || isDown(match, receiver) ||
          receiver.kind === "King")
      ? []
      : [{ tile, path, receiver }]
  })

export interface ShotLine {
  /** The goal-mouth square aimed at, one column off the board. */
  readonly target: Tile
  readonly path: ReadonlyArray<Tile>
  readonly blockers: ReadonlyArray<Piece>
  readonly length: number
}

/**
 * The lines from a piece into the goal it attacks. Opponents on the line may
 * block the ball. A teammate on the line is in the way.
 */
export const shotLinesFor = (
  grid: Grid,
  piece: Piece
): ReadonlyArray<ShotLine> => {
  const column = goalColumn(piece.side)
  const { x: fromX, y: fromY } = piece.tile
  const pattern = profiles[piece.kind].kick
  if (pattern._tag === "Leap") {
    return pattern.offsets.flatMap((offset) => {
      const [dx, dy] = mirrored(piece.side, offset)
      const target = { x: fromX + dx, y: fromY + dy }
      return target.x === column && GOAL_ROWS.includes(target.y)
        ? [{ target, path: [], blockers: [], length: Math.max(Math.abs(dx), Math.abs(dy)) }]
        : []
    })
  }
  const length = Math.abs(column - fromX)
  if (length > pattern.range) return []
  const dx = forward(piece.side)
  const lines: Array<ShotLine> = []
  for (const direction of pattern.directions) {
    if (direction[0] !== 1) continue
    const dy = direction[1]
    const target = { x: column, y: fromY + dy * length }
    if (!GOAL_ROWS.includes(target.y)) continue
    const path: Array<Tile> = []
    const blockers: Array<Piece> = []
    let open = true
    for (let step = 1; step < length; step++) {
      const tile = { x: fromX + dx * step, y: fromY + dy * step }
      if (!onBoard(tile.x, tile.y)) {
        open = false
        break
      }
      const other = grid[indexOf(tile)]
      if (other !== undefined && other.side === piece.side) {
        open = false
        break
      }
      if (other !== undefined && other.kind !== "King") blockers.push(other)
      path.push(tile)
    }
    if (open) lines.push({ target, path, blockers, length })
  }
  return lines
}

// ---------------------------------------------------------------------------
// Odds. Every chance is a whole percentage, as it is shown to the player.
// ---------------------------------------------------------------------------

const clamp = (value: number, low: number, high: number): number =>
  Math.round(Math.min(high, Math.max(low, value)))

const interceptChance = (defender: Piece, passer: Piece): number =>
  clamp(26 + 4 * (defender.stats.defence - passer.stats.pass), 8, 50)

/** Opponents who guard a square the ball crosses, and how likely each cuts it. */
export const interceptorsOf = (
  match: Match,
  passer: Piece,
  kick: Kick
): ReadonlyArray<{ readonly piece: Piece; readonly chance: number }> => {
  const lane = [...kick.path, kick.tile]
  return match.pieces.flatMap((piece) =>
    piece.side !== passer.side && !isDown(match, piece) &&
      lane.some((tile) => guards(piece, tile))
      ? [{ piece, chance: interceptChance(piece, passer) }]
      : []
  )
}

export const BLOCK_CHANCE = 35
const SAVE_BY_OFFSET = [66, 38, 14]

export interface ShotOdds {
  readonly onTarget: number
  readonly save: number
  readonly keeper: Piece | undefined
}

/** Accuracy falls with distance. The save depends on how far off the line the King is. */
export const shotOdds = (
  match: Match,
  shooter: Piece,
  line: ShotLine
): ShotOdds => {
  const onTarget = clamp(
    80 + 3 * shooter.stats.shot - 6 * (line.length - 1),
    25,
    98
  )
  const keeper = match.pieces.find((piece) =>
    piece.side !== shooter.side && piece.kind === "King"
  )
  if (keeper === undefined || isDown(match, keeper)) {
    return { onTarget, save: 0, keeper: undefined }
  }
  const mouth = { x: lastColumn(shooter.side), y: line.target.y }
  const offset = Math.min(
    ...[...line.path, mouth]
      .filter((tile) => !sameTile(tile, shooter.tile))
      .map((tile) => distance(tile, keeper.tile)),
    // A shot from on the line itself leaves the target as the only square.
    distance(line.target, keeper.tile)
  )
  const base = SAVE_BY_OFFSET[offset]
  return {
    onTarget,
    save: base === undefined ? 0 : clamp(
      base + 3 * (keeper.stats.defence - 8) + 2 * (line.length - 1),
      5,
      88
    ),
    keeper
  }
}

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

export const Step = UiSchema.TaggedEnum({
  /** Run to an empty square. */
  Move: { id: Schema.String, to: Tile },
  Pass: { id: Schema.String, to: Tile },
  Shoot: { id: Schema.String, target: Tile },
  Tackle: { id: Schema.String },
  EndTurn: {},
  /** Carry on after a goal or at half-time. */
  Resume: {}
})
export type Step = typeof Step.Type

const Contest = {
  by: Schema.String,
  on: Schema.String,
  chance: Schema.Number
}

export const MatchEvent = UiSchema.TaggedEnum({
  Passed: { by: Schema.String, to: Schema.String },
  PlayedIntoSpace: { by: Schema.String, tile: Tile },
  CollectedBall: { by: Schema.String },
  Intercepted: Contest,
  Tackled: { by: Schema.String, on: Schema.String },
  Scored: { by: Schema.String, side: Side, chance: Schema.Number },
  Saved: Contest,
  Blocked: Contest,
  MissedTarget: { by: Schema.String, chance: Schema.Number },
  Promoted: { by: Schema.String },
  StartedTurn: { side: Side },
  ReachedHalfTime: {},
  ReachedFullTime: {}
})
export type MatchEvent = typeof MatchEvent.Type

export interface Played {
  readonly match: Match
  readonly events: ReadonlyArray<MatchEvent>
}

/** Answers "does this happen?" for a chance in per cent. */
export type Dice = (chance: number) => boolean

class IllegalStep extends Error {}

const patch = (match: Match, id: string, changes: Partial<Piece>): Match => ({
  ...match,
  pieces: match.pieces.map((piece) =>
    piece.id === id ? { ...piece, ...changes } : piece
  )
})

/** Tackled: out of the game for the rest of this turn and the next. */
const knockDown = (match: Match, id: string): Match =>
  patch(match, id, { downUntil: match.turn + 2 })

const give = (match: Match, id: string): Match => ({
  ...match,
  ball: Ball.Held({ by: id })
})

const spend = (match: Match, id: string, used: "ran" | "played"): Match => ({
  ...patch(match, id, { [used]: true }),
  orders: match.orders - 1
})

const promote = (
  match: Match,
  id: string,
  events: Array<MatchEvent>
): Match => {
  const piece = pieceById(match, id)!
  if (piece.kind !== "Pawn" || piece.tile.x !== lastColumn(piece.side)) {
    return match
  }
  events.push(MatchEvent.Promoted({ by: id }))
  return patch(match, id, { kind: "Queen", stats: profiles.Queen.stats })
}

const endTurn = (match: Match, events: Array<MatchEvent>): Match => {
  const minute = match.minute + minutesPerTurn[match.pace]
  const ended: Match = {
    ...match,
    minute: Math.min(minute, HALF_MINUTES * match.half),
    turn: match.turn + 1,
    side: opponent(match.side),
    orders: ORDERS_PER_TURN,
    tackled: false,
    pieces: match.pieces.map((piece) =>
      piece.ran || piece.played
        ? { ...piece, ran: false, played: false }
        : piece
    )
  }
  if (ended.status._tag === "Scored") return ended
  return whistle(ended, events)
}

/** Blows for half-time or full-time when the clock is up. */
const whistle = (match: Match, events: Array<MatchEvent>): Match => {
  if (match.minute < HALF_MINUTES * match.half) {
    events.push(MatchEvent.StartedTurn({ side: match.side }))
    return match
  }
  if (match.half === 1) {
    events.push(MatchEvent.ReachedHalfTime())
    return { ...match, status: Status.HalfTime() }
  }
  events.push(MatchEvent.ReachedFullTime())
  return { ...match, status: Status.FullTime() }
}

const resume = (match: Match, events: Array<MatchEvent>): Match => {
  if (match.status._tag === "HalfTime") {
    const next = secondHalf(match)
    events.push(MatchEvent.StartedTurn({ side: next.side }))
    return next
  }
  if (match.status._tag === "Scored") {
    if (match.minute >= HALF_MINUTES * match.half) return whistle(match, events)
    const next = kickOff(match, opponent(match.status.side))
    events.push(MatchEvent.StartedTurn({ side: next.side }))
    return next
  }
  throw new IllegalStep("Nothing to resume")
}

/** The piece named by a step, when it may take one. */
const actor = (
  match: Match,
  id: string,
  may: (match: Match, piece: Piece) => boolean
): Piece => {
  const piece = pieceById(match, id)
  if (piece === undefined || !may(match, piece)) {
    throw new IllegalStep(`${id} can't take that order`)
  }
  return piece
}

/**
 * Plays one step with the given dice. Throws on an illegal step: the board
 * offers only legal ones, so one that isn't is a defect.
 */
export const play = (match: Match, step: Step, dice: Dice): Played => {
  const events: Array<MatchEvent> = []
  const done = (match: Match): Played => ({ match, events })

  switch (step._tag) {
    case "Move": {
      const piece = actor(match, step.id, canRun)
      const grid = gridOf(match)
      const run = moveReach(match, grid, piece).find(({ tile }) =>
        sameTile(tile, step.to)
      )
      if (run === undefined || grid[indexOf(step.to)] !== undefined) {
        throw new IllegalStep("Not a square it can run to")
      }
      let next = patch(match, piece.id, { tile: step.to })
      if (match.ball._tag === "Loose") {
        const loose = match.ball.tile
        // Running over a loose ball picks it up.
        if ([...run.path, step.to].some((tile) => sameTile(tile, loose))) {
          next = give(next, piece.id)
          events.push(MatchEvent.CollectedBall({ by: piece.id }))
        }
      }
      return done(promote(spend(next, piece.id, "ran"), piece.id, events))
    }

    case "Pass": {
      const piece = actor(match, step.id, canPlay)
      const kick = holdsBall(match, piece)
        ? kicksFor(match, gridOf(match), piece).find(({ tile }) =>
          sameTile(tile, step.to)
        )
        : undefined
      if (kick === undefined) throw new IllegalStep("No pass there")
      for (const { chance, piece: defender } of interceptorsOf(match, piece, kick)) {
        if (dice(chance)) {
          events.push(
            MatchEvent.Intercepted({ by: defender.id, on: piece.id, chance })
          )
          return done(spend(give(match, defender.id), piece.id, "played"))
        }
      }
      if (kick.receiver === undefined) {
        events.push(MatchEvent.PlayedIntoSpace({ by: piece.id, tile: step.to }))
        return done(
          spend(
            { ...match, ball: Ball.Loose({ tile: step.to }) },
            piece.id,
            "played"
          )
        )
      }
      events.push(MatchEvent.Passed({ by: piece.id, to: kick.receiver.id }))
      return done(spend(give(match, kick.receiver.id), piece.id, "played"))
    }

    case "Shoot": {
      const piece = actor(match, step.id, canPlay)
      const line = holdsBall(match, piece)
        ? shotLinesFor(gridOf(match), piece).find(({ target }) =>
          sameTile(target, step.target)
        )
        : undefined
      if (line === undefined) throw new IllegalStep("No shot there")
      const odds = shotOdds(match, piece, line)
      const shot = spend(match, piece.id, "played")
      const keeper = match.pieces.find((other) =>
        other.side !== piece.side && other.kind === "King"
      )!
      if (!dice(odds.onTarget)) {
        events.push(
          MatchEvent.MissedTarget({ by: piece.id, chance: odds.onTarget })
        )
        // A goal kick, so the King is on their feet for it.
        return done(
          endTurn(give(patch(shot, keeper.id, { downUntil: 0 }), keeper.id), events)
        )
      }
      for (const blocker of line.blockers) {
        if (!isDown(match, blocker) && dice(BLOCK_CHANCE)) {
          events.push(MatchEvent.Blocked({
            by: blocker.id,
            on: piece.id,
            chance: BLOCK_CHANCE
          }))
          return done(endTurn(give(shot, blocker.id), events))
        }
      }
      if (odds.save > 0 && dice(odds.save)) {
        events.push(
          MatchEvent.Saved({ by: keeper.id, on: piece.id, chance: odds.save })
        )
        return done(endTurn(give(shot, keeper.id), events))
      }
      events.push(MatchEvent.Scored({
        by: piece.id,
        side: piece.side,
        chance: shotChance(match, piece, line)
      }))
      return done(endTurn({
        ...shot,
        ball: Ball.InNet({ tile: line.target }),
        score: { ...shot.score, [piece.side]: shot.score[piece.side] + 1 },
        status: Status.Scored({ side: piece.side, by: piece.id })
      }, events))
    }

    case "Tackle": {
      const piece = actor(match, step.id, canPlay)
      const carrier = tackleTarget(match, piece)
      if (match.tackled || carrier === undefined) throw new IllegalStep("Nobody to tackle")
      events.push(MatchEvent.Tackled({ by: piece.id, on: carrier.id }))
      // It costs an order, and leaves the winner free to kick the ball.
      const won = { ...match, tackled: true, orders: match.orders - 1 }
      return done(give(knockDown(won, carrier.id), piece.id))
    }

    case "EndTurn":
      if (match.status._tag !== "Playing") throw new IllegalStep("Not in play")
      return done(endTurn(match, events))

    case "Resume":
      return done(resume(match, events))
  }
}

/** The opposing carrier, when it stands on a square this piece captures on. */
export const tackleTarget = (match: Match, piece: Piece): Piece | undefined => {
  const carrier = carrierOf(match)
  return carrier !== undefined && carrier.side !== piece.side &&
      guards(piece, carrier.tile)
    ? carrier
    : undefined
}

// ---------------------------------------------------------------------------
// Dice and forecasts
// ---------------------------------------------------------------------------

/** One roll of a small seeded generator (mulberry32). */
const roll = (seed: number): readonly [value: number, seed: number] => {
  const next = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(next ^ (next >>> 15), 1 | next)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next]
}

/** Plays a step with the match's own dice. */
export const playSeeded = (
  match: Match,
  step: Step
): Played & { readonly rolled: boolean } => {
  let seed = match.seed
  const played = play(match, step, (chance) => {
    const [value, next] = roll(seed)
    seed = next
    return value * 100 < chance
  })
  return {
    events: played.events,
    match: { ...played.match, seed },
    rolled: seed !== match.seed
  }
}

export interface Outcome extends Played {
  /** Probability between 0 and 1. The outcomes of a step add up to 1. */
  readonly probability: number
}

/**
 * Every way a step can turn out. It runs the real rules once per branch of
 * the dice, so a forecast can't disagree with what the dice then do.
 */
export const outcomesOf = (match: Match, step: Step): ReadonlyArray<Outcome> => {
  const out: Array<Outcome> = []
  const explore = (script: ReadonlyArray<boolean>) => {
    let index = 0
    let probability = 1
    const open: Array<ReadonlyArray<boolean>> = []
    const taken: Array<boolean> = []
    const played = play(match, step, (chance) => {
      const scripted = script[index]
      const result = scripted ?? false
      if (scripted === undefined) open.push([...taken, true])
      index++
      taken.push(result)
      probability *= (result ? chance : 100 - chance) / 100
      return result
    })
    if (probability > 0) out.push({ ...played, probability })
    for (const next of open) explore(next)
  }
  explore([])
  return out
}

/** Did the side that played the step get what it wanted from it? */
export const cameOff = ({ events, match }: Outcome, side: Side): boolean =>
  match.status._tag === "Scored"
    ? match.status.side === side
    : !events.some((event) =>
      event._tag === "Intercepted" || event._tag === "Saved" ||
      event._tag === "Blocked" || event._tag === "MissedTarget"
    )

/** The chance in per cent that a step does what the player wants. */
export const chanceOf = (match: Match, step: Step): number =>
  Math.round(
    100 * outcomesOf(match, step)
      .filter((outcome) => cameOff(outcome, match.side))
      .reduce((sum, { probability }) => sum + probability, 0)
  )

/** `chanceOf` a shot, worked out directly because the rival asks so often. */
export const shotChance = (
  match: Match,
  shooter: Piece,
  line: ShotLine
): number => {
  const { onTarget, save } = shotOdds(match, shooter, line)
  const blocked = line.blockers.reduce(
    (through, blocker) =>
      isDown(match, blocker) ? through : through * (1 - BLOCK_CHANCE / 100),
    1
  )
  return Math.round(onTarget * blocked * (1 - save / 100))
}

export const bestShot = (match: Match, grid: Grid, piece: Piece): number =>
  shotLinesFor(grid, piece).reduce(
    (best, line) => Math.max(best, shotChance(match, piece, line)),
    0
  )

/** Is the side to move facing a carrier with a line into its goal? */
export const isCheck = (match: Match): boolean => {
  const carrier = carrierOf(match)
  return match.status._tag === "Playing" && carrier !== undefined &&
    carrier.side !== match.side && !isDown(match, carrier) &&
    shotLinesFor(gridOf(match), carrier).length > 0
}

/** Every square a side could tackle on next turn: run, then capture. */
export const dangerFrom = (match: Match, side: Side): ReadonlySet<number> => {
  const grid = gridOf(match)
  const out = new Set<number>()
  for (const piece of match.pieces) {
    // Anyone back on their feet by that side's next turn counts.
    const nextTurn = match.side === side ? match.turn : match.turn + 1
    if (piece.side !== side || nextTurn < piece.downUntil) continue
    for (const tile of [piece.tile, ...movesFor(match, grid, piece)]) {
      for (const guarded of guardedBy({ ...piece, tile })) {
        out.add(indexOf(guarded))
      }
    }
  }
  return out
}
