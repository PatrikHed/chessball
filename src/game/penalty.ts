import { Command } from "@effect/ui"
import { Effect } from "effect"
import { GameMessage, type GameModel } from "./GameDef.ts"

// These follow the penalty animations in styles.css, in milliseconds.
/** The run-up is over and the ball leaves the spot. */
export const KICK_STRUCK = 420
/** The ball reaches the net or the keeper. */
export const KICK_ARRIVES = 840
/** The result has been seen, and the next taker can step up. */
export const KICK_SETTLES = 2300

/** Whether a kick is in the air, so that nothing can be picked. */
export const isKicking = (model: GameModel): boolean => model.kick !== null

export const WatchKick = Command.make(
  "game/WatchKick",
  {},
  () =>
    Effect.sleep(KICK_SETTLES).pipe(Effect.as(GameMessage.KickSettled()))
)
