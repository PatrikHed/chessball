import { progress, type Side } from "../domain/Board.ts"
import type { Match } from "../domain/Match.ts"
import { carrierOf, gridOf, shotLinesFor } from "../domain/Rules.ts"
import type { Scorebook } from "../domain/Scorebook.ts"

export interface Momentum {
  /** The Ivory share of the crowd, from 8 to 92. */
  readonly ivory: number
  /** Who the crowd is behind, or `null` when it is even. */
  readonly leader: Side | null
}

const crowd = (match: Match, book: Scorebook, side: Side): number =>
  match.pieces
    .filter((piece) => piece.side === side)
    .reduce((sum, piece) => {
      const done = book.tallies[piece.id]
      return done === undefined
        ? sum
        : sum + done.goals * 26 + done.saves * 14 +
          done.interceptions * 7 + done.tackles * 6 + done.passes * 1.5
    }, 0)

const threatOf = (match: Match): number => {
  const carrier = carrierOf(match)
  if (carrier === undefined) return 0
  const pull = (progress(carrier.side, carrier.tile.x) - 0.5) * 18 +
    (shotLinesFor(gridOf(match), carrier).length > 0 ? 9 : 0)
  return carrier.side === "Ivory" ? pull : -pull
}

export const momentumOf = (match: Match, book: Scorebook): Momentum => {
  const diff = crowd(match, book, "Ivory") - crowd(match, book, "Ebony") +
    threatOf(match)
  const ivory = Math.round(
    Math.min(92, Math.max(8, 50 + 42 * Math.tanh(diff / 22)))
  )
  return {
    ivory,
    leader: ivory >= 62 ? "Ivory" : ivory <= 38 ? "Ebony" : null
  }
}
