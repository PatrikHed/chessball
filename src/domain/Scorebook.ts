import { Schema } from "effect"
import type { Match } from "./Match.ts"
import type { Piece } from "./Piece.ts"
import { type MatchEvent, pieceById } from "./Rules.ts"

/** What one piece has done. Shootouts don't count, as in football. */
export const Tally = Schema.Struct({
  goals: Schema.Number,
  assists: Schema.Number,
  /** Passes a team-mate got to, balls played into space included. */
  passes: Schema.Number,
  /** Tackles that weren't dodged, on or off the ball. */
  tackles: Schema.Number,
  interceptions: Schema.Number,
  saves: Schema.Number
})
export type Tally = typeof Tally.Type

/** Tallies by piece id. A piece that has done nothing yet has none. */
export const Tallies = Schema.Record(Schema.String, Tally)
export type Tallies = typeof Tallies.Type

export const Scorebook = Schema.Struct({
  tallies: Tallies,
  /**
   * The pass that would be the assist if its receiver scored now. `to` is
   * `null` while the ball is still loose.
   */
  lastPass: Schema.NullOr(Schema.Struct({
    by: Schema.String,
    to: Schema.NullOr(Schema.String)
  }))
})
export type Scorebook = typeof Scorebook.Type

export const emptyScorebook: Scorebook = { tallies: {}, lastPass: null }

const emptyTally: Tally = {
  goals: 0,
  assists: 0,
  passes: 0,
  tackles: 0,
  interceptions: 0,
  saves: 0
}

const credit = (
  tallies: Tallies,
  id: string,
  feat: keyof Tally
): Tallies => {
  const tally = tallies[id] ?? emptyTally
  return { ...tallies, [id]: { ...tally, [feat]: tally[feat] + 1 } }
}

const recordEvent = (
  match: Match,
  { lastPass, tallies }: Scorebook,
  event: MatchEvent
): Scorebook => {
  switch (event._tag) {
    case "Passed":
      return {
        tallies: credit(tallies, event.by, "passes"),
        lastPass: { by: event.by, to: event.to }
      }
    case "PlayedIntoSpace":
    case "Cleared":
      return { tallies, lastPass: { by: event.by, to: null } }
    case "CollectedBall": {
      const passer = lastPass?.to === null ? lastPass.by : undefined
      const arrived = passer !== undefined && passer !== event.by &&
        pieceById(match, passer)?.side === pieceById(match, event.by)?.side
      return arrived
        ? {
          tallies: credit(tallies, passer, "passes"),
          lastPass: { by: passer, to: event.by }
        }
        : { tallies, lastPass: null }
    }
    case "Scored": {
      const scored = credit(tallies, event.by, "goals")
      return {
        tallies: lastPass?.to === event.by
          ? credit(scored, lastPass.by, "assists")
          : scored,
        lastPass: null
      }
    }
    case "Tackled":
      return {
        tallies: credit(tallies, event.by, "tackles"),
        lastPass: event.stole ? null : lastPass
      }
    case "Intercepted":
      return {
        tallies: credit(tallies, event.by, "interceptions"),
        lastPass: null
      }
    case "Saved":
      return { tallies: credit(tallies, event.by, "saves"), lastPass: null }
    case "Blocked":
    case "MissedTarget":
    case "ReachedHalfTime":
      return { tallies, lastPass: null }
    default:
      return { tallies, lastPass }
  }
}

/** Writes down what a step led to. `match` is the match after it. */
export const record = (
  book: Scorebook,
  match: Match,
  events: ReadonlyArray<MatchEvent>
): Scorebook =>
  events.reduce((book, event) => recordEvent(match, book, event), book)

/** Adds a match's tallies for these pieces to the ones from before. */
export const addTallies = (
  before: Tallies,
  match: Tallies,
  squad: ReadonlyArray<Piece>
): Tallies => {
  const total: Record<string, Tally> = { ...before }
  for (const { id } of squad) {
    const more = match[id]
    if (more === undefined) continue
    const had = total[id] ?? emptyTally
    total[id] = {
      goals: had.goals + more.goals,
      assists: had.assists + more.assists,
      passes: had.passes + more.passes,
      tackles: had.tackles + more.tackles,
      interceptions: had.interceptions + more.interceptions,
      saves: had.saves + more.saves
    }
  }
  return total
}

export interface Leaders {
  readonly count: number
  /** Everyone level at the top, in squad order. Empty when nobody has any. */
  readonly pieces: ReadonlyArray<Piece>
}

export const leadersIn = (
  squad: ReadonlyArray<Piece>,
  tallies: Tallies,
  feat: keyof Tally
): Leaders => {
  const countOf = ({ id }: Piece) => tallies[id]?.[feat] ?? 0
  const count = Math.max(0, ...squad.map(countOf))
  return {
    count,
    pieces: count === 0 ? [] : squad.filter((piece) => countOf(piece) === count)
  }
}
