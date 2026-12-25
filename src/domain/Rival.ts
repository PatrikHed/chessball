import { Schema } from "effect"
import {
  CENTRE_X,
  CENTRE_Y,
  distance,
  forward,
  lastColumn,
  opponent,
  progress,
  sameTile,
  type Side,
  type Tile,
  WIDTH
} from "./Board.ts"
import type { Match } from "./Match.ts"
import { anchorOf, hasAbility, type Kind, type Piece } from "./Piece.ts"
import {
  ballTile,
  bestShot,
  cameOff,
  canClear,
  canDodge,
  canPlay,
  canRally,
  canRun,
  canTackle,
  carrierOf,
  type Grid,
  gridOf,
  guards,
  holdsBall,
  isDown,
  kicksFor,
  longPassTargetsFor,
  movesFor,
  outcomesOf,
  pieceById,
  shotLinesFor,
  Step,
  tackleTargets
} from "./Rules.ts"

/** How well the computer plays. */
export const Level = Schema.Literals(["Amateur", "Professional", "Grandmaster"])
export type Level = typeof Level.Type

interface Skill {
  /**
   * How far off each order's value is misjudged, in the units of `valueOf`,
   * where a goal is 100. A weaker rival sees the same options less clearly.
   */
  readonly blur: number
  /** How many lines of play it keeps in mind while planning a turn. */
  readonly width: number
  /** How many orders ahead it plans. */
  readonly depth: number
}

const skills: Record<Level, Skill> = {
  Amateur: { blur: 12, width: 4, depth: 2 },
  Professional: { blur: 4, width: 8, depth: 4 },
  Grandmaster: { blur: 0.5, width: 24, depth: 5 }
}

/** The best shot a piece has from where it stands or after one run. */
const threat = (match: Match, grid: Grid, piece: Piece): number => {
  if (progress(piece.side, piece.tile.x) < 0.4) return 0
  let best = bestShot(match, grid, piece)
  for (const tile of movesFor(match, grid, piece)) {
    const moved = { ...piece, tile }
    // The lines only need the square itself, and it blocks nothing behind it.
    best = Math.max(best, bestShot(match, grid, moved))
  }
  return best / 100
}

/**
 * Whether anyone can win the ball off the carrier next turn. A tackle always
 * does, unless the carrier dodges it. Then only a Tireless piece can try again.
 */
const canBeTackled = (match: Match, grid: Grid, carrier: Piece): boolean =>
  match.pieces.some((piece) =>
    piece.side !== carrier.side && match.turn + 1 >= piece.downUntil &&
    (!canDodge(carrier) || hasAbility(piece, "Tireless")) &&
    distance(piece.tile, carrier.tile) <= 6 &&
    (guards(piece, carrier.tile) ||
      movesFor(match, grid, piece).some((tile) =>
        guards(piece, carrier.tile, tile)
      ))
  )

/** How much of the ground between the ball and a goal a side has covered. */
const cover = (match: Match, side: Side, ball: Tile): number => {
  const goal = { x: lastColumn(opponent(side)), y: CENTRE_Y }
  const span = Math.max(1, Math.abs(ball.x - goal.x))
  let total = 0
  for (const piece of match.pieces) {
    if (piece.side !== side || isDown(match, piece)) continue
    const along = (ball.x - piece.tile.x) * forward(side)
    if (along <= 0 || piece.kind === "King") continue
    const lineY = ball.y + (goal.y - ball.y) * (along / span)
    total += Math.max(0, 1 - Math.abs(piece.tile.y - lineY) / 4)
  }
  return Math.min(total, 4)
}

/**
 * How dangerous a side's two best-placed runners would be if the ball found
 * them. A piece that runs can't also shoot in the same turn, so attackers have
 * to be there before the pass.
 */
const openings = (match: Match, grid: Grid, side: Side): number => {
  let first = 0
  let second = 0
  for (const piece of match.pieces) {
    if (
      piece.side !== side || isDown(match, piece) || carrierOf(match) === piece
    ) continue
    const chance = threat(match, grid, piece)
    if (chance > first) {
      second = first
      first = chance
    } else if (chance > second) second = chance
  }
  return first + second
}

/** How far each role joins an attack, in squares beyond its place in the line-up. */
const push: Record<Kind, number> = {
  King: 0,
  Rook: 2,
  Pawn: 3,
  Knight: 5,
  Bishop: 5,
  Queen: 5
}

/** Formation, pushed up with the ball and dropped back without it. */
const shape = (match: Match, side: Side, ball: Tile): number => {
  const attacking = carrierOf(match)?.side === side
  const drift = (ball.x - CENTRE_X) * 0.5
  let total = 0
  for (const piece of match.pieces) {
    if (piece.side !== side) continue
    const anchor = anchorOf(piece)
    if (piece.kind === "King") {
      // On the line, shading towards the ball.
      const y = CENTRE_Y + Math.max(-1, Math.min(1, (ball.y - CENTRE_Y) / 3))
      total += 1.6 *
        (Math.abs(piece.tile.x - anchor.x) + Math.abs(piece.tile.y - y))
      continue
    }
    const x = Math.max(1, Math.min(WIDTH - 2, anchor.x + drift + forward(side) * (attacking ? push[piece.kind] : -0.5)))
    const y = anchor.y + (ball.y - anchor.y) * 0.25
    total += 0.3 * Math.abs(piece.tile.x - x) + 0.2 * Math.abs(piece.tile.y - y)
  }
  return total
}

/** The weights the computer scores positions with. */
export interface Tactics {
  readonly possession: number
  readonly upfield: number
  readonly threat: number
  readonly openings: number
  readonly risk: number
  readonly shape: number
  readonly unmarked: number
  readonly press: number
  readonly cover: number
  readonly dodge: number
}

export type TacticName = keyof Tactics

/** Multipliers on the base weights. A weight left out stays as it is. */
export type Style = Partial<Record<TacticName, number>>

/**
 * Settled by playing variants against each other a few dozen matches at a
 * time. `threat` has to stay well under what a shot is worth, or the rival
 * would rather admire a chance than take it.
 */
const weights: Tactics = {
  possession: 3,
  upfield: 22,
  threat: 12,
  openings: 10,
  risk: 0.45,
  shape: 0.15,
  unmarked: 0.6,
  press: 6,
  cover: 0.8,
  dodge: 4
}

export const tacticsFor = (style?: Style): Tactics => ({
  possession: weights.possession * (style?.possession ?? 1),
  upfield: weights.upfield * (style?.upfield ?? 1),
  threat: weights.threat * (style?.threat ?? 1),
  openings: weights.openings * (style?.openings ?? 1),
  risk: weights.risk * (style?.risk ?? 1),
  shape: weights.shape * (style?.shape ?? 1),
  unmarked: weights.unmarked * (style?.unmarked ?? 1),
  press: weights.press * (style?.press ?? 1),
  cover: weights.cover * (style?.cover ?? 1),
  dodge: weights.dodge * (style?.dodge ?? 1)
})

const baseTactics = tacticsFor()

/**
 * The crowding a side gets without trying. Counting only what is above it keeps
 * a good press from making it look clever to give the ball away.
 */
const LOOSE_PRESS = 2.5

/**
 * The most crowding that counts. Past this, surrounding the carrier would be
 * worth more than taking the ball off it, and the tackle would never come.
 */
const FULL_PRESS = 4

/** What having the ball is worth, `upfield` from 0 (own line) to 1. */
const possession = (upfield: number, tactics: Tactics): number =>
  tactics.possession + tactics.upfield * upfield * upfield

/** What an attack is worth to the side on the ball when it has the next turn. */
const attack = (
  match: Match,
  grid: Grid,
  carrier: Piece,
  tactics: Tactics
): number =>
  possession(progress(carrier.side, carrier.tile.x), tactics) +
  tactics.threat * threat(match, grid, carrier) +
  tactics.openings * openings(match, grid, carrier.side)

/**
 * How closely a side has crowded the ball. Without it nobody goes near a
 * carrier they can't reach yet, and it can sit on the ball until full-time.
 */
const closing = (match: Match, side: Side, ball: Tile): number => {
  let total = 0
  for (const piece of match.pieces) {
    if (piece.side !== side || piece.kind === "King" || isDown(match, piece)) {
      continue
    }
    total += Math.max(0, 1 - (distance(piece.tile, ball) - 1) / 5)
  }
  return total
}

/** Pieces of `side` that reach a square by running, whoever's turn it is. */
const reaches = (match: Match, grid: Grid, side: Side, tile: Tile): boolean =>
  match.pieces.some((piece) =>
    piece.side === side && match.turn + 1 >= piece.downUntil &&
    distance(piece.tile, tile) <= 4 &&
    movesFor(match, grid, piece).some((to) => sameTile(to, tile))
  )

/**
 * How good it is for `me` to end the turn here, with the other side to move. A
 * goal is worth 100. Looking further ahead is the search's job.
 */
export const valueOf = (
  match: Match,
  me: Side,
  tactics: Tactics = baseTactics
): number => {
  if (match.status._tag === "Scored") {
    return match.status.side === me ? 100 : -100
  }
  const them = opponent(me)
  const grid = gridOf(match)
  const ball = ballTile(match)
  const value = -tactics.shape * shape(match, me, ball)

  const carrier = carrierOf(match)
  if (carrier === undefined) {
    if (reaches(match, grid, them, ball)) {
      return value - possession(progress(them, ball.x), tactics)
    }
    return value + (reaches(match, grid, me, ball) ? 0.3 : 0) *
        possession(progress(me, ball.x), tactics)
  }

  if (carrier.side === me) {
    const risk = canBeTackled(match, grid, carrier) ? tactics.risk : 0
    // Losing it costs no more than the attack: a tackle can win it straight back.
    return value + (1 - risk) * attack(match, grid, carrier, tactics)
  }

  let open = 0
  for (const kick of kicksFor(match, grid, carrier)) {
    if (kick.receiver === undefined) continue
    const marked = match.pieces.some((piece) =>
      piece.side === me && !isDown(match, piece) && guards(piece, kick.tile)
    )
    if (!marked) open += 0.5 + progress(them, kick.tile.x)
  }
  // A Dribbler dodges once a match, so a tackle that only uses that up is still
  // progress. Without this nobody tries, and it can sit on the ball for good.
  // Garrincha gets the dodge back every turn, so there is nothing to use up.
  const dodge = canDodge(carrier) && !hasAbility(carrier, "Garrincha")
    ? tactics.dodge
    : 0
  return value - dodge - attack(match, grid, carrier, tactics) -
    tactics.unmarked * open + tactics.cover * cover(match, me, ball) +
    tactics.press *
      (Math.min(FULL_PRESS, closing(match, me, ball)) - LOOSE_PRESS)
}

/** Every order open to the side to move. */
export const ordersFor = (match: Match): ReadonlyArray<Step> => {
  const grid = gridOf(match)
  const carrier = carrierOf(match)
  return match.pieces.flatMap((piece): ReadonlyArray<Step> => {
    const { id } = piece
    const runs: ReadonlyArray<Step> = !canRun(match, piece)
      ? []
      : movesFor(match, grid, piece).map((to) => Step.Move({ id, to }))
    const rally: ReadonlyArray<Step> = canRally(match, piece)
      ? [Step.Rally({ id })]
      : []
    if (!canPlay(match, piece)) return [...runs, ...rally]
    const tackles: ReadonlyArray<Step> = !canTackle(match, piece)
      ? []
      : tackleTargets(match, piece).map((target) =>
        Step.Tackle({ id, on: target.id })
      )
    if (piece === carrier) {
      const clears: ReadonlyArray<Step> = canClear(match, piece)
        ? hasAbility(piece, "LongPasser")
          ? longPassTargetsFor(match, piece).map((to) =>
            Step.Clear({ id, to })
          )
          : [Step.Clear({ id, to: null })]
        : []
      return [
        ...runs,
        ...kicksFor(match, grid, piece).map(({ tile }) =>
          Step.Pass({ id, to: tile })
        ),
        ...shotLinesFor(grid, piece).map(({ target }) =>
          Step.Shoot({ id, target })
        ),
        ...clears,
        ...tackles,
        ...rally
      ]
    }
    return [...runs, ...tackles, ...rally]
  })
}

/**
 * A line of play partway through a turn. It follows the branch where each
 * order comes off. The branches where one doesn't are valued where they
 * happen and added to `banked`.
 */
interface Line {
  readonly first: Step
  readonly match: Match
  /** How likely everything so far comes off. */
  readonly likely: number
  readonly banked: number
  readonly value: number
  /** Whether the latest order was about the ball. */
  readonly onBall: boolean
}

const extend = (
  match: Match,
  step: Step,
  from: { readonly likely: number; readonly banked: number; readonly first: Step },
  me: Side,
  blur: () => number,
  tactics: Tactics
): Line => {
  const outcomes = outcomesOf(match, step)
  const intended = outcomes.find((outcome) => cameOff(outcome, me)) ??
    outcomes[0]!
  let banked = from.banked
  for (const outcome of outcomes) {
    if (outcome === intended) continue
    banked += from.likely * outcome.probability *
      valueOf(outcome.match, me, tactics)
  }
  const likely = from.likely * intended.probability
  return {
    first: from.first,
    match: intended.match,
    likely,
    banked,
    value: banked + likely * valueOf(intended.match, me, tactics) + blur(),
    onBall: isOnBall(match, intended.match, step)
  }
}

/** Plays the ball, carries it, fetches it, or gets close enough to tackle. */
const isOnBall = (before: Match, after: Match, step: Step): boolean => {
  if (step._tag !== "Move" || carrierOf(before)?.id === step.id) return true
  const piece = pieceById(after, step.id)
  return piece !== undefined &&
    (holdsBall(after, piece) ||
      (!after.tackled && canPlay(after, piece) &&
        tackleTargets(after, piece).length > 0))
}

/** Two orders that lead to the same board in either order are one line. */
const boardKey = ({ ball, pieces }: Match): string => {
  let key = ball._tag === "Held" ? ball.by : `${ball.tile.x},${ball.tile.y}`
  for (const piece of pieces) {
    const { tile } = piece
    key += String.fromCharCode(
      48 + (tile.y * WIDTH + tile.x) * 128 +
        (piece.ran ? 1 : 0) +
        (piece.played ? 2 : 0) +
        (piece.ranAgain ? 4 : 0) +
        (piece.playedAgain ? 8 : 0) +
        (piece.dodgeUsed ? 16 : 0) +
        (piece.tackledExtra ? 32 : 0) +
        (piece.captainUsed ? 64 : 0)
    )
  }
  return key
}

/** The best lines, half of them on the ball, which can look worse at first. */
const shortlist = (
  lines: ReadonlyArray<Line>,
  width: number
): ReadonlyArray<Line> => {
  const seen = new Set<string>()
  const distinct = [...lines]
    .sort((a, b) => b.value - a.value)
    .filter(({ match }) => {
      const key = boardKey(match)
      return !seen.has(key) && seen.add(key)
    })
  const half = Math.ceil(width / 2)
  return [
    ...distinct.filter(({ onBall }) => onBall).slice(0, half),
    ...distinct.filter(({ onBall }) => !onBall).slice(0, half)
  ]
}

/**
 * The next order for the side to move, or `EndTurn` when nothing improves on
 * standing still. It plans the rest of the turn and returns the first step.
 * The caller asks again after each one, since the dice may have changed the
 * plan.
 */
export const chooseOrder = (
  match: Match,
  level: Level,
  random: () => number,
  style?: Style
): Step => {
  const me = match.side
  const skill = skills[level]
  const tactics = tacticsFor(style)
  const blur = () => (random() - 0.5) * skill.blur
  const start = { likely: 1, banked: 0 }

  const orders = ordersFor(match)
  const clears = orders.filter(({ _tag }) => _tag === "Clear")
  const [clear] = clears
  // A King on the ball always clears it first. Holding on costs about half a
  // goal, and the search can't see that: it only plans on from one of the many
  // squares the ball may land on. Only a Long passer chooses where it goes.
  if (clear !== undefined && clears.length === 1) return clear

  let best = clear === undefined
    ? { first: Step.EndTurn() as Step, value: valueOf(match, me, tactics) }
    : { first: clear, value: -Infinity }
  const consider = (lines: ReadonlyArray<Line>) => {
    for (const line of lines) if (line.value > best.value) best = line
  }

  let lines = shortlist(
    (clear === undefined ? orders : clears).map((step) =>
      extend(match, step, { ...start, first: step }, me, blur, tactics)
    ),
    skill.width
  )
  consider(lines)
  for (let ahead = 1; ahead < skill.depth; ahead++) {
    const next = lines.flatMap((line) =>
      line.match.side === me && line.match.status._tag === "Playing"
        ? ordersFor(line.match).map((step) =>
          extend(line.match, step, line, me, blur, tactics)
        )
        : []
    )
    if (next.length === 0) break
    lines = shortlist(next, skill.width)
    consider(lines)
  }
  return best.first
}
