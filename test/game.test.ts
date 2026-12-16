import { HtmlCommand } from "@effect/ui/html"
import { Story } from "@effect/ui/testing"
import { expect, test } from "bun:test"
import { Effect, type Scope } from "effect"
import { carrierOf, pieceById, Step } from "../src/domain/Rules.ts"
import { GameNoDeps } from "../src/game/Game.ts"
import { GameMessage, type Opponent } from "../src/game/GameDef.ts"
import { ChooseRivalOrder } from "../src/game/RivalPlayer.ts"

const click = (x: number, y: number) => GameMessage.ClickedTile({ tile: { x, y } })
const hover = (x: number, y: number) => GameMessage.HoveredTile({ tile: { x, y } })

const begin = (opponent: Opponent) =>
  Story.make(GameNoDeps, { opponent, pace: "Rapid", seed: 5 }).pipe(
    // The pitch takes the keyboard as the match starts.
    Effect.map((story) =>
      story.resolve(HtmlCommand.Focus, { found: true })
    )
  )

const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(effect))

test("selecting a piece and clicking a square runs there, and undo takes it back", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(5, 3))
    expect(story.model.selected).toBe("Ivory/queen")
    story.send(click(5, 4))
    expect(pieceById(story.model.match, "Ivory/queen")?.tile).toEqual({ x: 5, y: 4 })
    expect(story.model.match.orders).toBe(4)
    story.send(GameMessage.RequestedUndo())
    expect(pieceById(story.model.match, "Ivory/queen")?.tile).toEqual({ x: 5, y: 3 })
    expect(story.model.match.orders).toBe(5)
  })))

/** Ivory's Queen plays it into space past a Knight who may cut it out. */
const riskyPass = click(4, 2)

test("a risky square shows its odds on the first tap and plays on the second", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(5, 3)).send(GameMessage.PickedAim({ aim: "Pass" })).send(riskyPass)
    expect(story.model.match.orders).toBe(5)
    expect(story.model.cursor).toEqual({ x: 4, y: 2 })
    story.send(riskyPass)
    expect(story.model.match.orders).toBe(4)
    // Dice were rolled, so there is no way back.
    expect(story.model.past).toEqual([])
  })))

test("a mouse has hovered already, so one click is enough", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(5, 3)).send(GameMessage.PickedAim({ aim: "Pass" }))
      .send(hover(4, 2)).send(riskyPass)
    expect(story.model.match.orders).toBe(4)
  })))

test("a tackle is certain, so it takes one tap and can be undone", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    // Ebony's Queen walks up to the ball.
    story.send(GameMessage.RequestedEndTurn()).send(click(7, 3)).send(click(6, 3))
      .send(click(5, 3))
    expect(carrierOf(story.model.match)?.id).toBe("Ebony/queen")
    expect(story.model.headline).not.toBeNull()
    story.send(GameMessage.RequestedUndo())
    expect(carrierOf(story.model.match)?.id).toBe("Ivory/queen")
  })))

test("the rival is asked on its turn, and its orders are played until it ends it", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Professional")
    story.send(GameMessage.RequestedEndTurn())
    expect(story.model.match.side).toBe("Ebony")
    // Clicks don't move its pieces meanwhile.
    story.keepPending(ChooseRivalOrder).send(click(7, 3))
    expect(story.model.selected).toBeNull()
    story.resolve(
      ChooseRivalOrder,
      GameMessage.ChoseRivalOrder({
        step: Step.Move({ id: "Ebony/queen", to: { x: 7, y: 4 } })
      })
    ).resolve(
      ChooseRivalOrder,
      GameMessage.ChoseRivalOrder({ step: Step.EndTurn() })
    )
    expect(story.model.match).toMatchObject({ side: "Ivory", turn: 2 })
    expect(pieceById(story.model.match, "Ebony/queen")?.tile).toEqual({ x: 7, y: 4 })
  })))
