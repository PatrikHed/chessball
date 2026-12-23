import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import {
  CENTRE_X,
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
  PenaltyDirection,
  penaltyKeeperId,
  penaltyShooterId,
  secondHalf,
  shootoutWinner,
  startPenalties,
  Status
} from "./Match.ts"
import {
  guardOffsetsFor,
  hasAbility,
  kickPatternsFor,
  movePatternsFor,
  type Offset,
  type Pattern,
  passPatternsFor,
  type Piece,
  profiles,
  type Stats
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

const actionsPerTurn = (piece: Piece): number =>
  hasAbility(piece, "ExtraAction") ? 2 : 1

export const runsUsed = (piece: Piece): number =>
  (piece.ran ? 1 : 0) + (piece.ranAgain ? 1 : 0)

export const playsUsed = (piece: Piece): number =>
  (piece.played ? 1 : 0) + (piece.playedAgain ? 1 : 0)

export const canRun = (match: Match, piece: Piece): boolean =>
  canTakeOrder(match, piece) && runsUsed(piece) < actionsPerTurn(piece)

/** Can still kick or tackle, if there is anything to kick or tackle. */
export const canPlay = (match: Match, piece: Piece): boolean =>
  canTakeOrder(match, piece) && playsUsed(piece) < actionsPerTurn(piece)

export const canTackle = (match: Match, piece: Piece): boolean =>
  !match.tackled ||
  (hasAbility(piece, "Tireless") && !piece.tackledExtra)

export const canDodge = (piece: Piece): boolean =>
  (hasAbility(piece, "Dribbler") || hasAbility(piece, "Garrincha")) &&
  !piece.dodgeUsed

export const canRally = (match: Match, piece: Piece): boolean =>
  canTakeOrder(match, piece) && hasAbility(piece, "Captain") &&
  !piece.captainUsed

export const canClear = (match: Match, piece: Piece): boolean =>
  canPlay(match, piece) && holdsBall(match, piece) && piece.kind === "King"

const mirrored = (side: Side, [dx, dy]: Offset): Offset => [
  dx * forward(side),
  dy
]

/** The squares a piece captures on: where it tackles, and the lanes it cuts. */
export const guardedBy = (piece: Piece): ReadonlyArray<Tile> => {
  const out: Array<Tile> = []
  for (const offset of guardOffsetsFor(piece)) {
    const [dx, dy] = mirrored(piece.side, offset)
    const x = piece.tile.x + dx
    const y = piece.tile.y + dy
    if (onBoard(x, y)) out.push({ x, y })
  }
  return out
}

/** Whether a piece guards a square from where it stands, or would from `from`. */
export const guards = (
  piece: Piece,
  tile: Tile,
  from: Tile = piece.tile
): boolean => {
  const dx = (tile.x - from.x) * forward(piece.side)
  const dy = tile.y - from.y
  for (const offset of guardOffsetsFor(piece)) {
    if (offset[0] === dx && offset[1] === dy) return true
  }
  return false
}

interface Reach {
  readonly tile: Tile
  /** Squares crossed on the way there, without either end. Empty for a leap. */
  readonly path: ReadonlyArray<Tile>
  readonly bonus?: BonusStart
}

export type MoveBonus = "SideStep" | "BackStep" | "CheckersJump"

interface BonusStart {
  readonly tile: Tile
  readonly bonus: MoveBonus
  readonly jumped?: Piece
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
  const ahead = forward(piece.side)
  for (const direction of pattern.directions) {
    const dx = direction[0] * ahead
    const dy = direction[1]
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

const bonusStarts = (
  grid: Grid,
  piece: Piece
): ReadonlyArray<BonusStart> => {
  const out: Array<BonusStart> = []
  const { x, y } = piece.tile
  const empty = (tile: Tile) =>
    onBoard(tile.x, tile.y) && grid[indexOf(tile)] === undefined
  if (hasAbility(piece, "SideStep")) {
    for (const dy of [-1, 1]) {
      const tile = { x, y: y + dy }
      if (empty(tile)) out.push({ tile, bonus: "SideStep" })
    }
  }
  if (hasAbility(piece, "BackStep")) {
    const tile = { x: x - forward(piece.side), y }
    if (empty(tile)) out.push({ tile, bonus: "BackStep" })
  }
  if (hasAbility(piece, "CheckersJump")) {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const over = { x: x + dx, y: y + dy }
      const land = { x: x + 2 * dx, y: y + 2 * dy }
      const jumped = onBoard(over.x, over.y) ? grid[indexOf(over)] : undefined
      if (
        jumped !== undefined && jumped.side !== piece.side && empty(land)
      ) out.push({ tile: land, bonus: "CheckersJump", jumped })
    }
  }
  return out
}

const moveReach = (match: Match, grid: Grid, piece: Piece) => {
  // Running with the ball costs a step.
  const shorter = holdsBall(match, piece) ? 1 : 0
  const patterns = movePatternsFor(piece)
  const out: Array<Reach> = patterns.flatMap((pattern) =>
    reach(grid, piece, pattern, shorter)
  )
  const landingGrid = grid.slice()
  landingGrid[indexOf(piece.tile)] = undefined
  for (const start of bonusStarts(grid, piece)) {
    out.push({ tile: start.tile, path: [], bonus: start })
    const stepped = { ...piece, tile: start.tile }
    for (const pattern of patterns) {
      for (const run of reach(landingGrid, stepped, pattern, shorter)) {
        out.push({
          tile: run.tile,
          path: [start.tile, ...run.path],
          bonus: start
        })
      }
    }
  }
  return out
}

export interface MoveRoute {
  readonly bonus: MoveBonus | null
  readonly via: Tile | null
  readonly jumped: Piece | undefined
  readonly extended: boolean
}

/** How a run gets to its square: which bonus step it uses, and whether it needed extra range. */
export const moveRouteFor = (
  match: Match,
  piece: Piece,
  to: Tile
): MoveRoute | undefined => {
  const grid = gridOf(match)
  if (grid[indexOf(to)] !== undefined) return undefined
  const route = moveReach(match, grid, piece).find(({ tile }) =>
    sameTile(tile, to)
  )
  if (route === undefined) return undefined
  const base = moveReach(match, grid, {
    ...piece,
    ranges: { ...piece.ranges, move: 0 }
  })
  return {
    bonus: route.bonus?.bonus ?? null,
    via: route.bonus?.tile ?? null,
    jumped: route.bonus?.jumped,
    extended: !base.some(({ tile }) => sameTile(tile, to))
  }
}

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
 * Teammates and empty squares a piece could play the ball to: the squares it
 * can walk to, plus the eight around it. A Pawn passes like a Queen. There are
 * no back-passes: a King gets the ball from a save or by fetching it.
 */
export const kicksFor = (
  match: Match,
  grid: Grid,
  piece: Piece
): ReadonlyArray<Kick> =>
  uniqueByTile(
    passPatternsFor(piece).flatMap((pattern) =>
      reach(grid, piece, pattern, 0)
    )
  ).flatMap(({ path, tile }) => {
    const receiver = grid[indexOf(tile)]
    return receiver !== undefined &&
        (receiver.side !== piece.side || isDown(match, receiver) ||
          receiver.kind === "King")
      ? []
      : [{ tile, path, receiver }]
  })

export const CLEAR_HALF_WIDTH = 2

const CLEAR_BAND: ReadonlyArray<Tile> = tiles.filter((tile) =>
  Math.abs(tile.x - CENTRE_X) <= CLEAR_HALF_WIDTH
)

const linePath = (from: Tile, to: Tile): ReadonlyArray<Tile> => {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const steps = Math.max(Math.abs(dx), Math.abs(dy))
  const out: Array<Tile> = []
  for (let step = 1; step < steps; step++) {
    const tile = {
      x: Math.round(from.x + (dx * step) / steps),
      y: Math.round(from.y + (dy * step) / steps)
    }
    if (!out.some((seen) => sameTile(seen, tile))) out.push(tile)
  }
  return out
}

export const clearTilesFor = (match: Match): ReadonlyArray<Tile> => {
  const grid = gridOf(match)
  return CLEAR_BAND.filter((tile) => grid[indexOf(tile)] === undefined)
}

export const longPassFor = (
  match: Match,
  piece: Piece,
  tile: Tile
): Kick | undefined => {
  if (
    !onBoard(tile.x, tile.y) ||
    Math.abs(tile.x - CENTRE_X) > CLEAR_HALF_WIDTH ||
    sameTile(tile, piece.tile)
  ) return undefined
  const receiver = gridOf(match)[indexOf(tile)]
  if (
    receiver !== undefined &&
    (receiver.side !== piece.side || receiver.id === piece.id ||
      isDown(match, receiver) || receiver.kind === "King")
  ) return undefined
  return { tile, path: linePath(piece.tile, tile), receiver }
}

export const longPassTargetsFor = (
  match: Match,
  piece: Piece
): ReadonlyArray<Tile> =>
  CLEAR_BAND.flatMap((tile) =>
    longPassFor(match, piece, tile) === undefined ? [] : [tile]
  )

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
  const lines: Array<ShotLine> = []
  const add = (line: ShotLine) => {
    // Two lines to one square cross the same squares, unless one is a leap.
    const known = lines.some(({ path, target }) =>
      sameTile(target, line.target) && path.length === line.path.length
    )
    if (!known) lines.push(line)
  }
  for (const pattern of kickPatternsFor(piece)) {
    if (pattern._tag === "Leap") {
      for (const offset of pattern.offsets) {
        const [dx, dy] = mirrored(piece.side, offset)
        const target = { x: fromX + dx, y: fromY + dy }
        if (target.x === column && GOAL_ROWS.includes(target.y)) {
          add({
            target,
            path: [],
            blockers: [],
            length: Math.max(Math.abs(dx), Math.abs(dy))
          })
        }
      }
      continue
    }
    const length = Math.abs(column - fromX)
    if (length > pattern.range) continue
    const dx = forward(piece.side)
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
      if (open) add({ target, path, blockers, length })
    }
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
  // A shot from on the line itself leaves the target as the only square.
  let offset = distance(line.target, keeper.tile)
  if (!sameTile(mouth, shooter.tile)) {
    offset = Math.min(offset, distance(mouth, keeper.tile))
  }
  for (const tile of line.path) {
    offset = Math.min(offset, distance(tile, keeper.tile))
  }
  const base = SAVE_BY_OFFSET[offset]
  const floor = hasAbility(keeper, "KeeperReach") ? 20 : 5
  return {
    onTarget,
    save: base === undefined ? 0 : clamp(
      base + 3 * (keeper.stats.defence - 8) + 2 * (line.length - 1),
      floor,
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
  Tackle: { id: Schema.String, on: Schema.String },
  /** Substitution: swap two of your pieces once a match. */
  Swap: { first: Schema.String, second: Schema.String },
  /**
   * Captain's armband: let pieces within two squares run again, and give back
   * the orders their runs cost.
   */
  Rally: { id: Schema.String },
  /** Keeper clearance: random without `to`, aimed with Long passer. */
  Clear: { id: Schema.String, to: Schema.NullOr(Tile) },
  EndTurn: {},
  /** Carry on after a goal or at half-time. */
  Resume: {},
  Penalty: {
    shot: Schema.NullOr(PenaltyDirection),
    save: Schema.NullOr(PenaltyDirection)
  }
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
  Tackled: { by: Schema.String, on: Schema.String, stole: Schema.Boolean },
  Dodged: { by: Schema.String, on: Schema.String },
  Substituted: { first: Schema.String, second: Schema.String },
  Rallied: { by: Schema.String },
  Cleared: { by: Schema.String, tile: Tile },
  Scored: { by: Schema.String, side: Side, chance: Schema.Number },
  Saved: Contest,
  Blocked: Contest,
  MissedTarget: { by: Schema.String, chance: Schema.Number },
  Promoted: { by: Schema.String },
  StartedTurn: { side: Side },
  ReachedHalfTime: {},
  ReachedFullTime: {},
  PenaltiesStarted: { side: Side },
  PenaltyTaken: {
    side: Side,
    shooter: Schema.String,
    keeper: Schema.String,
    shot: PenaltyDirection,
    save: PenaltyDirection,
    scored: Schema.Boolean
  },
  PenaltiesDecided: { side: Side }
})
export type MatchEvent = typeof MatchEvent.Type

export interface Played {
  readonly match: Match
  readonly events: ReadonlyArray<MatchEvent>
}

/** Answers "does this happen?" for a chance in per cent. */
export type Dice = ((chance: number) => boolean) & {
  readonly pick?: (count: number) => number
}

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

const spend = (match: Match, id: string, used: "ran" | "played"): Match => {
  const piece = pieceById(match, id)!
  const again = used === "ran" ? "ranAgain" : "playedAgain"
  const changes = piece[used] ? { [again]: true } : { [used]: true }
  return { ...patch(match, id, changes), orders: match.orders - 1 }
}

const bestStats = (a: Stats, b: Stats): Stats => ({
  pass: Math.max(a.pass, b.pass),
  shot: Math.max(a.shot, b.shot),
  defence: Math.max(a.defence, b.defence)
})

const promote = (
  match: Match,
  id: string,
  events: Array<MatchEvent>
): Match => {
  const piece = pieceById(match, id)!
  if (!piece.kinds.includes("Pawn") || piece.tile.x !== lastColumn(piece.side)) {
    return match
  }
  events.push(MatchEvent.Promoted({ by: id }))
  const kinds = [...new Set(piece.kinds.map((kind) =>
    kind === "Pawn" ? "Queen" : kind
  ))]
  return patch(match, id, {
    kind: piece.kind === "Pawn" ? "Queen" : piece.kind,
    kinds,
    stats: piece.kinds.length > 1
      ? bestStats(piece.stats, profiles.Queen.stats)
      : profiles.Queen.stats
  })
}

const endTurn = (match: Match, events: Array<MatchEvent>): Match => {
  const minute = match.minute + minutesPerTurn[match.pace]
  const nextSide = opponent(match.side)
  const ended: Match = {
    ...match,
    minute: Math.min(minute, HALF_MINUTES * match.half),
    turn: match.turn + 1,
    side: nextSide,
    orders: match.orderLimits[nextSide],
    tackled: false,
    pieces: match.pieces.map((piece) => {
      const dodgeUsed = hasAbility(piece, "Garrincha") ? false : piece.dodgeUsed
      return piece.ran || piece.ranAgain || piece.played ||
          piece.playedAgain || piece.tackledExtra || piece.captainUsed ||
          dodgeUsed !== piece.dodgeUsed
        ? {
          ...piece,
          ran: false,
          ranAgain: false,
          played: false,
          playedAgain: false,
          tackledExtra: false,
          captainUsed: false,
          dodgeUsed
        }
        : piece
    })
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
  if (match.score.Ivory === match.score.Ebony && match.penalties.winner === null) {
    const started = startPenalties(match)
    events.push(MatchEvent.PenaltiesStarted({ side: started.side }))
    return started
  }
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

    case "Clear": {
      const piece = actor(match, step.id, canClear)
      if (step.to === null) {
        if (hasAbility(piece, "LongPasser")) {
          throw new IllegalStep("Aim the long pass")
        }
        const options = clearTilesFor(match)
        if (options.length === 0) throw new IllegalStep("Nowhere to clear to")
        const index = dice.pick === undefined ? 0 : dice.pick(options.length)
        const to = options[
          Math.min(options.length - 1, Math.max(0, index))
        ]!
        events.push(MatchEvent.Cleared({ by: piece.id, tile: to }))
        return done(
          spend(
            { ...match, ball: Ball.Loose({ tile: to }) },
            piece.id,
            "played"
          )
        )
      }
      if (!hasAbility(piece, "LongPasser")) {
        throw new IllegalStep("This keeper can't aim a long pass")
      }
      const kick = longPassFor(match, piece, step.to)
      if (kick === undefined) throw new IllegalStep("No long pass there")
      for (const { chance, piece: defender } of interceptorsOf(match, piece, kick)) {
        if (dice(chance)) {
          events.push(
            MatchEvent.Intercepted({ by: defender.id, on: piece.id, chance })
          )
          return done(spend(give(match, defender.id), piece.id, "played"))
        }
      }
      if (kick.receiver === undefined) {
        events.push(MatchEvent.Cleared({ by: piece.id, tile: step.to }))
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
      const target = pieceById(match, step.on)
      const carrier = carrierOf(match)
      const allowed = target !== undefined &&
        tackleTargets(match, piece).some((other) => other.id === target.id)
      if (!allowed || !canTackle(match, piece)) {
        throw new IllegalStep("Nobody to tackle")
      }
      const usedExtra = match.tackled
      const tackledMatch: Match = {
        ...match,
        tackled: true,
        orders: match.orders - 1,
        pieces: usedExtra
          ? match.pieces.map((other) =>
            other.id === piece.id ? { ...other, tackledExtra: true } : other
          )
          : match.pieces
      }
      if (canDodge(target)) {
        events.push(MatchEvent.Dodged({ by: target.id, on: piece.id }))
        return done(patch(tackledMatch, target.id, { dodgeUsed: true }))
      }
      const stole = carrier?.id === target.id
      events.push(
        MatchEvent.Tackled({ by: piece.id, on: target.id, stole })
      )
      // It costs an order, and leaves the winner free to kick the ball.
      const knocked = knockDown(tackledMatch, target.id)
      const won = stole ? give(knocked, piece.id) : knocked
      return done(won)
    }

    case "Swap": {
      if (match.status._tag !== "Playing" || match.substitutionsLeft[match.side] <= 0) {
        throw new IllegalStep("No substitution left")
      }
      const first = pieceById(match, step.first)
      const second = pieceById(match, step.second)
      if (
        first === undefined || second === undefined || first.id === second.id ||
        first.side !== match.side || second.side !== match.side ||
        isDown(match, first) || isDown(match, second)
      ) throw new IllegalStep("Can't swap those pieces")
      const swapped = patch(
        patch(match, first.id, { tile: second.tile }),
        second.id,
        { tile: first.tile }
      )
      events.push(
        MatchEvent.Substituted({ first: first.id, second: second.id })
      )
      const promoted = promote(
        promote(swapped, first.id, events),
        second.id,
        events
      )
      return done({
        ...promoted,
        substitutionsLeft: {
          ...promoted.substitutionsLeft,
          [match.side]: promoted.substitutionsLeft[match.side] - 1
        }
      })
    }

    case "Rally": {
      const piece = actor(match, step.id, canRally)
      events.push(MatchEvent.Rallied({ by: piece.id }))
      const rallying = patch(match, piece.id, { captainUsed: true })
      let refund = 0
      const pieces = rallying.pieces.map((other) => {
        if (
          other.side !== piece.side || isDown(match, other) ||
          distance(other.tile, piece.tile) > 2
        ) return other
        refund += runsUsed(other)
        return { ...other, ran: false, ranAgain: false }
      })
      return done({ ...rallying, orders: rallying.orders - 1 + refund, pieces })
    }

    case "EndTurn":
      if (match.status._tag !== "Playing") throw new IllegalStep("Not in play")
      return done(endTurn(match, events))

    case "Resume":
      return done(resume(match, events))

    case "Penalty": {
      if (match.status._tag !== "Penalties" || match.penalties.winner !== null) {
        throw new IllegalStep("Not in a shootout")
      }
      const pick = (chosen: PenaltyDirection | null): PenaltyDirection => {
        if (chosen !== null) return chosen
        const count = PenaltyDirection.literals.length
        const index = dice.pick === undefined ? 0 : dice.pick(count)
        return PenaltyDirection.literals[
          Math.min(count - 1, Math.max(0, index))
        ] ?? "Center"
      }
      const side = match.side
      const shot = pick(step.shot)
      const save = pick(step.save)
      const shooter = penaltyShooterId(match, side)
      const keeper = penaltyKeeperId(match, opponent(side))
      const scored = shot !== save
      events.push(
        MatchEvent.PenaltyTaken({ side, shooter, keeper, shot, save, scored })
      )
      const score = {
        ...match.penalties.score,
        [side]: match.penalties.score[side] + (scored ? 1 : 0)
      }
      const kicks = [...match.penalties.kicks, {
        side,
        shooter,
        keeper,
        shot,
        save,
        scored
      }]
      const winner = shootoutWinner(kicks, score)
      const next: Match = {
        ...match,
        side: opponent(side),
        penalties: { kicks, score, winner }
      }
      if (winner !== null) {
        events.push(MatchEvent.PenaltiesDecided({ side: winner }))
        return done({ ...next, status: Status.FullTime() })
      }
      return done(next)
    }
  }
}

/**
 * Opponents this piece may tackle: the opposing carrier when it stands on a
 * square the piece guards, plus any other guarded opponent when an ability
 * allows a tackle off the ball.
 */
export const tackleTargets = (
  match: Match,
  piece: Piece
): ReadonlyArray<Piece> => {
  const carrier = carrierOf(match)
  const guardedOpponent = (other: Piece) =>
    other.side !== piece.side && !isDown(match, other) &&
    guards(piece, other.tile)
  const out: Array<Piece> = []
  if (carrier !== undefined && guardedOpponent(carrier)) out.push(carrier)
  const offTheBall = holdsBall(match, piece)
    ? hasAbility(piece, "CarrierTackle")
    : carrier?.side === piece.side && hasAbility(piece, "OffensiveTackle")
  if (offTheBall) {
    for (const other of match.pieces) {
      if (other.id === carrier?.id) continue
      if (guardedOpponent(other)) out.push(other)
    }
  }
  return out
}

/** The first opponent this piece may tackle, if any. */
export const tackleTarget = (match: Match, piece: Piece): Piece | undefined =>
  tackleTargets(match, piece)[0]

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
  const draw = (): number => {
    const [value, next] = roll(seed)
    seed = next
    return value
  }
  const dice: Dice = Object.assign(
    (chance: number) => draw() * 100 < chance,
    { pick: (count: number) => Math.min(count - 1, Math.floor(draw() * count)) }
  )
  const played = play(match, step, dice)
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
  type Choice = boolean | number
  const out: Array<Outcome> = []
  const explore = (script: ReadonlyArray<Choice>) => {
    let index = 0
    let probability = 1
    const open: Array<Array<Choice>> = []
    const taken: Array<Choice> = []
    const rollDie = (chance: number): boolean => {
      const scripted = script[index]
      let result = false
      if (typeof scripted === "boolean") result = scripted
      else open.push([...taken, true])
      index++
      taken.push(result)
      probability *= (result ? chance : 100 - chance) / 100
      return result
    }
    const pickOne = (count: number): number => {
      const scripted = script[index]
      let value = 0
      if (typeof scripted === "number") value = scripted
      else {
        for (let option = 1; option < count; option++) {
          open.push([...taken, option])
        }
      }
      index++
      taken.push(value)
      probability *= 1 / count
      return value
    }
    const dice: Dice = Object.assign(rollDie, { pick: pickOne })
    const played = play(match, step, dice)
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
      event._tag === "Blocked" || event._tag === "MissedTarget" ||
      event._tag === "Dodged"
    )

/** The chance in per cent that a step does what the player wants. */
export const chanceOf = (match: Match, step: Step): number => {
  if (step._tag === "Clear") {
    if (step.to === null) return 100
    const piece = pieceById(match, step.id)
    const kick = piece === undefined ? undefined : longPassFor(match, piece, step.to)
    if (piece === undefined || kick === undefined) return 0
    return Math.round(
      100 * interceptorsOf(match, piece, kick).reduce(
        (through, { chance }) => through * (1 - chance / 100),
        1
      )
    )
  }
  return Math.round(
    100 * outcomesOf(match, step)
      .filter((outcome) => cameOff(outcome, match.side))
      .reduce((sum, { probability }) => sum + probability, 0)
  )
}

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

/** Every square a piece could tackle on its side's next turn: run, then capture. */
export const dangerOf = (match: Match, piece: Piece): ReadonlySet<number> => {
  const out = new Set<number>()
  const nextTurn = match.side === piece.side ? match.turn : match.turn + 1
  if (nextTurn < piece.downUntil) return out
  const grid = gridOf(match)
  for (const tile of [piece.tile, ...movesFor(match, grid, piece)]) {
    for (const guarded of guardedBy({ ...piece, tile })) {
      out.add(indexOf(guarded))
    }
  }
  return out
}

/** Every square a side could tackle on next turn: run, then capture. */
export const dangerFrom = (match: Match, side: Side): ReadonlySet<number> => {
  const out = new Set<number>()
  for (const piece of match.pieces) {
    if (piece.side !== side) continue
    for (const square of dangerOf(match, piece)) out.add(square)
  }
  return out
}
