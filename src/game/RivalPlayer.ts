import { Command } from "@effect/ui"
import { Context, Effect, Layer, Random, Schema } from "effect"
import { ManagerId, managerOf } from "../domain/Managers.ts"
import { Match } from "../domain/Match.ts"
import { chooseOrder, Level } from "../domain/Rival.ts"
import type { Step } from "../domain/Rules.ts"
import { GameMessage } from "./GameDef.ts"

/** Decides what the computer does. A test can put a scripted one in its place. */
export class RivalPlayer extends Context.Service<RivalPlayer, {
  readonly choose: (
    match: Match,
    level: Level,
    manager: ManagerId | null
  ) => Effect.Effect<Step>
}>()("chessball/RivalPlayer") {
  static readonly layer = Layer.succeed(this, {
    choose: (match, level, manager) =>
      Effect.gen(function*() {
        // `chooseOrder` is plain and synchronous, so it gets its own small
        // generator, seeded from Effect's.
        let state = yield* Random.nextIntBetween(1, 2147483646)
        const style = manager === null ? undefined : managerOf(manager).style
        return yield* Effect.sync(() =>
          chooseOrder(match, level, () => {
            state = (state * 48271) % 2147483647
            return state / 2147483647
          }, style)
        )
      })
  })
}

/** Waits long enough for the last order to be seen, then plays the next one. */
export class ChooseRivalOrder extends Command.Service<ChooseRivalOrder>()(
  "game/ChooseRivalOrder",
  {
    args: {
      match: Match,
      level: Level,
      manager: Schema.NullOr(ManagerId),
      pause: Schema.Number
    },
    success: GameMessage
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const rival = yield* RivalPlayer
      return ({ level, manager, match, pause }) =>
        Effect.sleep(pause).pipe(
          Effect.andThen(rival.choose(match, level, manager)),
          Effect.map((step) => GameMessage.ChoseRivalOrder({ step }))
        )
    })
  )
}
