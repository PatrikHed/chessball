import { tileName } from "../domain/Board.ts"
import type { Match } from "../domain/Match.ts"
import { MatchEvent, pieceById } from "../domain/Rules.ts"

export interface Line {
  readonly text: string
  /** `clash` lines swung the match, and are also shown on the pitch. */
  readonly tone: "plain" | "clash" | "goal" | "whistle"
}

/** What the commentator says about an event, or nothing for the routine ones. */
export const describe = (match: Match, event: MatchEvent): Line | null => {
  const name = (id: string) => pieceById(match, id)?.name ?? id
  const clash = (text: string): Line => ({ text, tone: "clash" })
  return MatchEvent.match(event, {
    Passed: ({ by, to }): Line => ({
      text: `${name(by)} finds ${name(to)}.`,
      tone: "plain"
    }),
    PlayedIntoSpace: ({ by, tile }): Line => ({
      text: `${name(by)} plays it into space at ${tileName(tile)}.`,
      tone: "plain"
    }),
    CollectedBall: ({ by }): Line => ({
      text: `${name(by)} picks up the loose ball.`,
      tone: "plain"
    }),
    Intercepted: ({ by, chance, on }) =>
      clash(`${name(by)} cuts out ${name(on)}'s pass (${chance}%).`),
    Tackled: ({ by, on, stole }) =>
      clash(
        stole
          ? `${name(by)} takes the ball off ${name(on)}.`
          : `${name(by)} knocks ${name(on)} down.`
      ),
    Dodged: ({ by, on }) =>
      clash(`${name(by)} skips past ${name(on)}'s tackle.`),
    Substituted: ({ first, second }): Line => ({
      text: `${name(first)} and ${name(second)} swap places.`,
      tone: "clash"
    }),
    Rallied: ({ by }): Line => ({
      text: `${name(by)} rallies the pieces around them.`,
      tone: "clash"
    }),
    Cleared: ({ by, tile }): Line => ({
      text: `${name(by)} clears it to ${tileName(tile)}.`,
      tone: "plain"
    }),
    Scored: ({ by, chance }): Line => ({
      text: `Goal! ${name(by)} scores from a ${chance}% chance.`,
      tone: "goal"
    }),
    Saved: ({ by, chance, on }) =>
      clash(`${name(by)} saves from ${name(on)} (${chance}%).`),
    Blocked: ({ by, on }) => clash(`${name(by)} blocks ${name(on)}'s shot.`),
    MissedTarget: ({ by }) => clash(`${name(by)} puts it wide.`),
    Promoted: ({ by }): Line => ({
      text: `${name(by)} reaches the far line and is promoted to Queen!`,
      tone: "goal"
    }),
    StartedTurn: () => null,
    ReachedHalfTime: (): Line => ({ text: "Half-time.", tone: "whistle" }),
    ReachedFullTime: (): Line => ({ text: "Full-time.", tone: "whistle" }),
    PenaltiesStarted: (): Line => ({
      text: "Level after ninety minutes. Penalties decide it.",
      tone: "whistle"
    }),
    PenaltyTaken: ({ shooter, keeper, shot, save, scored }): Line =>
      scored
        ? {
          text: `Goal! ${name(shooter)} scores the penalty to the ${shot.toLowerCase()}.`,
          tone: "goal"
        }
        : clash(
          `${name(keeper)} guesses the ${save.toLowerCase()} and saves ${
            name(shooter)
          }'s penalty.`
        ),
    PenaltiesDecided: ({ side }): Line => ({
      text: `${side} win the shootout.`,
      tone: "whistle"
    })
  })
}
