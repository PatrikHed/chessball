import { Command, Component } from "@effect/ui"
import { Effect, Schema } from "effect"
import { sameTile, type Side } from "../domain/Board.ts"
import { type Match, matchWinner } from "../domain/Match.ts"
import type { MatchEvent, Step } from "../domain/Rules.ts"
import type { GameAction, Opponent } from "./GameDef.ts"
import { KICK_ARRIVES, KICK_SETTLES, KICK_STRUCK } from "./penalty.ts"
import { playCues, silence } from "./synth.ts"

export const Sound = Schema.Literals([
  "Select",
  "Step",
  "Kick",
  "Shot",
  "Trap",
  "Thud",
  "Tackle",
  "Dodge",
  "Net",
  "Cheer",
  "Horn",
  "Groan",
  "Rally",
  "Promote",
  "Turn",
  "Whistle",
  "HalfTime",
  "FullTime",
  "Win",
  "Lose"
])
export type Sound = typeof Sound.Type

/** A sound and how many milliseconds after the order it is heard. */
export const Cue = Schema.Struct({ sound: Sound, at: Schema.Number })
export type Cue = typeof Cue.Type

const cue = (sound: Sound, at = 0): Cue => ({ sound, at })

// These follow the animations in styles.css.
const RUN_ENDS = 200
const PASS_ARRIVES = 360
const SHOT_LEAVES = 120
const SHOT_ARRIVES = 540
/** Leaves a save or a miss time to be heard before the whistle. */
const AFTER_SHOT = 1400
/** Lets the final whistle finish before the result is played. */
const AFTER_FULL_TIME = 1300

const footsteps = ({ dragged, route, to, via }: GameAction): ReadonlyArray<Cue> => {
  if (dragged || route === "Run" || via === null) return [cue("Step", RUN_ENDS)]
  const jumps = route === "CheckersJump"
  if (sameTile(via, to)) return [cue("Step", jumps ? 440 : 180)]
  return jumps
    ? [cue("Step", 440), cue("Step", 560)]
    : [cue("Step", 150), cue("Step", 360)]
}

const actionCues = (action: GameAction): ReadonlyArray<Cue> => {
  switch (action.kind) {
    case "Move":
      return footsteps(action)
    case "Swap":
      return [cue("Step", 120), cue("Step", 260)]
    case "Rally":
      return [cue("Rally")]
    case "Tackle":
      return [cue(action.outcome === "Dodged" ? "Dodge" : "Tackle", 80)]
    case "Pass":
    case "Clear":
      return [
        cue("Kick"),
        ...(action.outcome === "Intercepted"
          ? [cue("Thud", PASS_ARRIVES)]
          : action.outcome === "Passed"
          ? [cue("Trap", PASS_ARRIVES)]
          : [])
      ]
    case "Shoot":
      return [
        cue("Shot", SHOT_LEAVES),
        ...(action.outcome === "Scored"
          ? [
            cue("Net", SHOT_ARRIVES),
            cue("Cheer", SHOT_ARRIVES),
            cue("Horn", SHOT_ARRIVES + 80)
          ]
          : action.outcome === "Missed"
          ? [cue("Groan", SHOT_ARRIVES)]
          : [cue("Thud", SHOT_ARRIVES), cue("Groan", SHOT_ARRIVES + 80)])
      ]
  }
}

/** What an order sounds like, from the kick to the referee's whistle. */
export const cuesFor = (options: {
  readonly step: Step
  readonly events: ReadonlyArray<MatchEvent>
  readonly action: GameAction | null
  /** The match after the order. */
  readonly match: Match
  readonly opponent: Opponent
  /** The side of the person listening. */
  readonly side?: Side
}): ReadonlyArray<Cue> => {
  const { action, events, match, opponent, side = "Ivory", step } = options
  const cues = action === null ? [] : [...actionCues(action)]
  const whistleAt = step._tag === "Shoot"
    ? AFTER_SHOT
    : step._tag === "Penalty"
    ? KICK_SETTLES
    : 0

  for (const event of events) {
    switch (event._tag) {
      case "Promoted":
        cues.push(cue("Promote", 420))
        break
      case "PenaltyTaken":
        cues.push(
          cue("Shot", KICK_STRUCK),
          ...(event.scored
            ? [
              cue("Net", KICK_ARRIVES),
              cue("Cheer", KICK_ARRIVES),
              cue("Horn", KICK_ARRIVES + 80)
            ]
            : [cue("Thud", KICK_ARRIVES), cue("Groan", KICK_ARRIVES + 80)])
        )
        break
      case "StartedTurn":
        if (step._tag === "Resume") cues.push(cue("Whistle"))
        else if (step._tag === "EndTurn") cues.push(cue("Turn"))
        break
      case "ReachedHalfTime":
        cues.push(cue("HalfTime", whistleAt))
        break
      case "ReachedFullTime":
      case "PenaltiesDecided":
        cues.push(cue("FullTime", whistleAt))
        break
    }
  }

  if (match.status._tag === "FullTime") {
    const lost = opponent !== "Friend" && matchWinner(match) !== side
    cues.push(cue(lost ? "Lose" : "Win", whistleAt + AFTER_FULL_TIME))
  }
  return cues
}

export const PlaySounds = Command.make(
  "game/PlaySounds",
  { args: { cues: Schema.Array(Cue) } },
  ({ cues }) =>
    Effect.sync(() => playCues(cues)).pipe(Effect.as(Component.noop))
)

export const StopSounds = Command.make(
  "game/StopSounds",
  {},
  () => Effect.sync(silence).pipe(Effect.as(Component.noop))
)
