import { Component } from "@effect/ui"
import { HtmlCommand } from "@effect/ui/html"
import { Story } from "@effect/ui/testing"
import { expect, test } from "bun:test"
import { Effect, type Scope } from "effect"
import { App, AppMessage, CreateRoom, ForgetSeat, JoinRoom } from "../src/App.ts"
import { newMatch, startPenalties } from "../src/domain/Match.ts"
import { pieceById, Step } from "../src/domain/Rules.ts"
import { Game, GameNoDeps } from "../src/game/Game.ts"
import { GameEvents, GameMessage } from "../src/game/GameDef.ts"
import { SendToRoom } from "../src/game/MatchLink.ts"
import { WatchKick } from "../src/game/penalty.ts"
import { isRivalTurn } from "../src/game/state.ts"
import { ClientMessage, type Seat } from "../src/online/Protocol.ts"
import {
  type Change,
  connect,
  disconnect,
  join,
  messageFor,
  newRoom,
  receive,
  type Room,
  tick
} from "../src/online/Room.ts"

const T0 = 1_000_000
const seat: Seat = {
  code: "abcdefghjk",
  token: "one",
  side: "Ivory",
  pace: "Rapid"
}
const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(effect))

const start = (): Room =>
  connect(
    connect(join(newRoom({ ...seat, now: T0 }), "two", T0)!, "Ivory", T0),
    "Ebony",
    T0
  )

const update = (
  { played, room }: Change,
  refused = false,
  side: Seat["side"] = "Ivory"
) =>
  GameMessage.ReceivedUpdate({
    update: messageFor(room, side, T0, { played, refused }),
    at: T0
  })

const begin = (room: Room = start(), side: Seat["side"] = "Ivory") =>
  Story.make(GameNoDeps, {
    opponent: "Online",
    pace: "Rapid",
    seed: 0,
    muted: true,
    seat: { ...seat, side }
  }).pipe(Effect.map((story) =>
    story.resolve(HtmlCommand.Focus, { found: true })
      .send(update({ room, played: null }, false, side))
  ))

const click = (x: number, y: number) => GameMessage.ClickedTile({ tile: { x, y } })
const answer = (room: Room, message: ClientMessage, seed = 7) =>
  receive(room, "Ivory", message, T0 + 1, seed)!
const order = (room: Room, step: Step) => ClientMessage.Order({ seq: room.seq, step })
const runStep = Step.Move({ id: "Ivory/striker", to: { x: 7, y: 6 } })

test("a run shows at once, and the room's answer changes nothing", () =>
  run(Effect.gen(function*() {
    const room = start()
    const story = yield* begin(room)
    story.send(click(7, 5)).send(click(7, 6))
    expect(pieceById(story.model.match, "Ivory/striker")?.tile)
      .toEqual({ x: 7, y: 6 })
    expect(story.model.online?.pending).toEqual({ foreseen: true })
    const message = order(room, runStep)
    story.expectHas(SendToRoom.make({ message })).resolve(SendToRoom, Component.noop)
    const { action } = story.model

    // One order at a time: this one waits for the answer.
    story.send(GameMessage.RequestedEndTurn())
    expect(story.model.match.side).toBe("Ivory")

    const change = answer(room, message)
    story.send(update(change))
    expect(story.model.match).toEqual(change.room.match)
    expect(story.model.action).toEqual(action)
    expect(story.model.online?.pending).toBeNull()
    expect(story.model.online?.status?.canUndo).toBe(true)
  })))

test("an order with dice waits for the room to roll them", () =>
  run(Effect.gen(function*() {
    const room = start()
    const story = yield* begin(room)
    const before = story.model.match
    story.send(click(7, 5)).send(GameMessage.PickedAim({ aim: "Pass" }))
      .send(click(7, 3)).send(click(7, 3))
    expect(story.model.match).toEqual(before)
    const message = order(
      room,
      Step.Pass({ id: "Ivory/striker", to: { x: 7, y: 3 } })
    )
    story.expectHas(SendToRoom.make({ message })).resolve(SendToRoom, Component.noop)
    const change = answer(room, message)
    story.send(update(change))
    expect(story.model.match).toEqual(change.room.match)
    expect(story.model.action?.kind).toBe("Pass")
    expect(story.model.log.length).toBeGreaterThan(0)
  })))

test("the room's board wins when the clock was faster than the player", () =>
  run(Effect.gen(function*() {
    const room = start()
    const story = yield* begin(room)
    story.send(click(7, 5)).send(click(7, 6)).resolve(SendToRoom, Component.noop)
    const ended = tick(room, T0 + 30_000, 7)!
    story.send(update(ended))
    expect(story.model.match).toEqual(ended.room.match)
    expect(pieceById(story.model.match, "Ivory/striker")?.tile)
      .toEqual({ x: 7, y: 5 })
    // The late order is refused, and that changes nothing more.
    story.send(update({ room: ended.room, played: null }, true))
    expect(story.model.match).toEqual(ended.room.match)
  })))

test("the opponent's orders are shown, and their turn can't be played", () =>
  run(Effect.gen(function*() {
    const room = start()
    const story = yield* begin(room, "Ebony")
    expect(isRivalTurn(story.model, "Online")).toBe(true)
    story.send(click(7, 5)).send(GameMessage.RequestedEndTurn())
      .send(GameMessage.RequestedNextPiece())
    expect(story.model.selected).toBeNull()
    const change = answer(room, order(room, runStep))
    story.send(update(change, false, "Ebony"))
    expect(story.model.action).toMatchObject({ kind: "Move", by: "Ivory/striker" })
    const ended = answer(change.room, order(change.room, Step.EndTurn()))
    story.send(update(ended, false, "Ebony"))
    expect(isRivalTurn(story.model, "Online")).toBe(false)
  })))

test("a lost connection stops play, and the next update catches up", () =>
  run(Effect.gen(function*() {
    const room = start()
    const story = yield* begin(room)
    story.send(click(7, 5)).send(click(7, 6)).resolve(SendToRoom, Component.noop)
      .send(GameMessage.LostRoom())
    expect(isRivalTurn(story.model, "Online")).toBe(true)
    // The order never arrived, so the run is taken back.
    story.send(update({ room, played: null }))
    expect(story.model.match).toEqual(room.match)
    expect(story.model.online).toMatchObject({ connected: true, pending: null })

    const away = disconnect(room, "Ebony", T0)
    story.send(update({ room: away, played: null }))
    expect(story.model.online?.awayUntil).toBe(T0 + 120_000)
  })))

test("both pick a penalty in secret and watch the same kick", () =>
  run(Effect.gen(function*() {
    const room = {
      ...start(),
      match: startPenalties(newMatch({ seed: 0, pace: "Rapid" }))
    }
    const story = yield* begin(room)
    const message = ClientMessage.PickPenalty({ seq: room.seq, direction: "Left" })
    story.send(GameMessage.PickedPenaltyDirection({ direction: "Left" }))
      .expectHas(SendToRoom.make({ message })).resolve(SendToRoom, Component.noop)
    // The first choice stands.
    story.send(GameMessage.PickedPenaltyDirection({ direction: "Right" }))
    expect(story.model.online?.status?.pick).toBe("Left")

    const picked = answer(room, message).room
    story.send(update({ room: picked, played: null }))
    expect(story.model.kick).toBeNull()
    const kicked = receive(
      picked,
      "Ebony",
      ClientMessage.PickPenalty({ seq: picked.seq, direction: "Right" }),
      T0,
      7
    )!
    story.send(update(kicked))
    expect(story.model.kick?.result).toMatchObject({ shot: "Left", save: "Right" })
    expect(story.model.match.penalties.kicks).toHaveLength(0)
    story.resolve(WatchKick, GameMessage.KickSettled())
    expect(story.model.match).toEqual(kicked.room.match)
  })))

test("leaving a match asks first, and resigning is up to the room", () =>
  run(Effect.gen(function*() {
    const room = start()
    const story = yield* begin(room)
    story.send(GameMessage.ClickedLeave())
    expect(story.model.online?.leaving).toBe(true)
    story.send(GameMessage.ClickedPlayOn())
      .resolve(HtmlCommand.Focus, { found: true })
    expect(story.model.online?.leaving).toBe(false)
    const message = ClientMessage.Resign()
    story.send(GameMessage.ClickedLeave()).send(GameMessage.ClickedResign())
      .expectHas(SendToRoom.make({ message })).resolve(SendToRoom, Component.noop)
      .send(update(answer(room, message)))
    expect(story.model.online?.status?.result)
      .toEqual({ winner: "Ebony", reason: "Resigned" })
    story.send(GameMessage.ClickedLeave()).emitted(GameEvents.Left())
  })))

test("a rematch starts on a clean board", () =>
  run(Effect.gen(function*() {
    const room = answer(start(), ClientMessage.Resign()).room
    const story = yield* begin(room)
    const message = ClientMessage.Rematch()
    story.send(GameMessage.RequestedRestart())
      .expectHas(SendToRoom.make({ message })).resolve(SendToRoom, Component.noop)
    const asked = answer(room, message).room
    const again = receive(asked, "Ebony", message, T0, 7)!
    story.send(update(again))
    expect(story.model.online?.status).toMatchObject({ phase: "Playing", round: 2 })
    expect(story.model.match.side).toBe("Ebony")
    expect(story.model.log).toEqual([])
  })))

test("an online match is created from the set-up, and left for it", () =>
  run(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedOpponent({ opponent: "Online" }))
      .send(AppMessage.ClickedKickOff())
      .resolve(CreateRoom, AppMessage.FailedTakeSeat({ problem: "Offline" }))
    expect(story.model).toMatchObject({ problem: "Offline", seating: false })
    story.send(AppMessage.ClickedKickOff())
      .resolve(CreateRoom, AppMessage.SucceededTakeSeat({ seat }))
    expect(story.model).toMatchObject({ seat, problem: null, seed: null })
    story.send(AppMessage.LeftGame()).resolve(ForgetSeat, Component.noop)
    expect(story.model.seat).toBeNull()
  })))

test("an invitation is joined, or put aside", () =>
  run(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.given({ ...story.model, invite: seat.code })
      .send(AppMessage.ClickedJoin())
      .resolve(JoinRoom, AppMessage.FailedTakeSeat({ problem: "Full" }))
    expect(story.model.problem).toBe("Full")
    story.send(AppMessage.ClickedDeclineInvite()).resolve(ForgetSeat, Component.noop)
    expect(story.model).toMatchObject({ invite: null, seat: null, problem: null })
    expect(Game).toBeDefined()
  })))
