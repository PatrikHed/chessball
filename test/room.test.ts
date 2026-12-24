import { expect, test } from "bun:test"
import type { Side } from "../src/domain/Board.ts"
import { type Match, newMatch, startPenalties } from "../src/domain/Match.ts"
import { pieceById, Step } from "../src/domain/Rules.ts"
import {
  AWAY_SECONDS,
  BREAK_SECONDS,
  ClientMessage,
  TURN_SECONDS
} from "../src/online/Protocol.ts"
import {
  connect,
  disconnect,
  isExpired,
  join,
  messageFor,
  newRoom,
  nextAlarm,
  receive,
  type Room,
  sideOf,
  tick
} from "../src/online/Room.ts"

const T0 = 1_000_000
const SEED = 7
const TURN = TURN_SECONDS * 1000
const AWAY = AWAY_SECONDS * 1000

const waiting = () =>
  newRoom({ code: "abcdefghjk", token: "one", pace: "Rapid", now: T0 })

const playing = (match?: Match): Room => {
  const joined = join(waiting(), "two", T0)!
  const room = connect(connect(joined, "Ivory", T0), "Ebony", T0)
  return match === undefined ? room : { ...room, match: { ...match, seed: 0 } }
}

const send = (room: Room, side: Side, message: ClientMessage, now = T0 + 1) =>
  receive(room, side, message, now, SEED)

const order = (room: Room, side: Side, step: Step, now = T0 + 1) =>
  send(room, side, ClientMessage.Order({ seq: room.seq, step }), now)

const run = Step.Move({ id: "Ivory/striker", to: { x: 7, y: 6 } })

test("the match starts once both players are there", () => {
  const joined = join(waiting(), "two", T0)!
  expect(join(joined, "three", T0)).toBeNull()
  const alone = connect(joined, "Ebony", T0)
  expect(alone.phase).toBe("Waiting")
  expect(alone.deadline).toBeNull()
  const room = connect(alone, "Ivory", T0 + 5000)
  expect(room.phase).toBe("Playing")
  expect(room.deadline).toBe(T0 + 5000 + TURN)
  expect(sideOf(room, "one")).toBe("Ivory")
  expect(sideOf(room, "two")).toBe("Ebony")
  expect(sideOf(room, "three")).toBeUndefined()
})

test("only the side to move is obeyed, once per board and by the rules", () => {
  const room = playing()
  expect(order(room, "Ebony", run)).toBeNull()
  expect(order(room, "Ebony", Step.EndTurn())).toBeNull()
  expect(order(room, "Ivory", Step.Resume())).toBeNull()
  expect(order(room, "Ivory", Step.Penalty({ shot: "Left", save: "Left" })))
    .toBeNull()
  expect(
    order(room, "Ivory", Step.Move({ id: "Ivory/striker", to: { x: 0, y: 0 } }))
  ).toBeNull()

  const moved = order(room, "Ivory", run)!
  expect(moved.played).toMatchObject({ by: "Ivory", rolled: false })
  expect(moved.room.match.orders).toBe(4)
  // The same message again was meant for the board before.
  expect(
    send(moved.room, "Ivory", ClientMessage.Order({ seq: room.seq, step: run }))
  ).toBeNull()
})

test("an order can be undone by the side that gave it, until dice are rolled", () => {
  const room = playing()
  const moved = order(room, "Ivory", run)!.room
  const undo = ClientMessage.Undo({ seq: moved.seq })
  expect(send(moved, "Ebony", undo)).toBeNull()
  const undone = send(moved, "Ivory", undo)!.room
  expect(undone.match).toEqual(room.match)
  expect(undone.seq).toBeGreaterThan(moved.seq)
  expect(undone.deadline).toBe(room.deadline)

  const risky = Step.Pass({ id: "Ivory/striker", to: { x: 7, y: 3 } })
  const rolled = order(room, "Ivory", risky)!
  expect(rolled.played?.rolled).toBe(true)
  expect(rolled.room.past).toHaveLength(0)
})

test("the clock ends a turn after thirty seconds, and not before", () => {
  const room = playing()
  expect(tick(room, T0 + TURN - 1, SEED)).toBeNull()
  const ended = tick(room, T0 + TURN, SEED)!
  expect(ended.played).toMatchObject({ by: null, step: { _tag: "EndTurn" } })
  expect(ended.room.match.side).toBe("Ebony")
  expect(ended.room.deadline).toBe(T0 + TURN + TURN)
  // Orders within the turn don't buy more time.
  expect(order(room, "Ivory", run, T0 + 9000)!.room.deadline).toBe(T0 + TURN)
})

test("the side that kicks off ends a break, or else the clock does", () => {
  const scored: Match = {
    ...newMatch({ seed: 0, pace: "Rapid" }),
    status: { _tag: "Scored", side: "Ivory", by: "Ivory/striker" }
  }
  const room = { ...playing(scored), deadline: T0 + BREAK_SECONDS * 1000 }
  expect(order(room, "Ivory", Step.Resume())).toBeNull()
  expect(order(room, "Ebony", Step.Resume())!.room.match.side).toBe("Ebony")
  const resumed = tick(room, T0 + BREAK_SECONDS * 1000, SEED)!.room
  expect(resumed.match.status._tag).toBe("Playing")
  expect(resumed.deadline).toBe(T0 + BREAK_SECONDS * 1000 + TURN)
})

test("a penalty is taken when both have picked, and neither can peek", () => {
  const room = playing(startPenalties(newMatch({ seed: 0, pace: "Rapid" })))
  const pick = (room: Room, side: Side, direction: "Left" | "Right") =>
    send(room, side, ClientMessage.PickPenalty({ seq: room.seq, direction }))
  const shot = pick(room, "Ivory", "Left")!
  expect(shot.played).toBeNull()
  expect(pick(shot.room, "Ivory", "Right")).toBeNull()
  const seen = messageFor(shot.room, "Ebony", T0, { played: null, refused: false })
  expect(seen.status).toMatchObject({ pick: null, opponentPicked: true })
  expect(JSON.stringify(seen)).not.toContain('"Left"')

  const kicked = pick(shot.room, "Ebony", "Right")!
  expect(kicked.room.match.penalties.kicks[0]).toMatchObject({
    side: "Ivory",
    shot: "Left",
    save: "Right",
    scored: true
  })
  expect(kicked.room.picks).toEqual({ Ivory: null, Ebony: null })
  // A player who doesn't pick in time has it picked for them.
  const late = tick(shot.room, T0 + TURN, SEED)!
  expect(late.room.match.penalties.kicks[0]?.shot).toBe("Left")
})

test("a player has two minutes to come back, and the turns go on meanwhile", () => {
  const left = disconnect(playing(), "Ivory", T0)
  expect(tick(left, T0 + TURN, SEED)?.played?.step._tag).toBe("EndTurn")
  let room = left
  for (let now = T0 + TURN; now < T0 + AWAY; now += TURN) {
    room = tick(room, now, SEED)!.room
  }
  expect(room.phase).toBe("Playing")
  expect(messageFor(room, "Ebony", T0 + AWAY - 1000, {
    played: null,
    refused: false
  }).awayLeft).toBe(1000)

  const back = connect(room, "Ivory", T0 + AWAY - 1)
  expect(tick(back, T0 + AWAY - 1, SEED)).toBeNull()

  const over = tick(room, T0 + AWAY, SEED)!.room
  expect(over.phase).toBe("Over")
  expect(over.result).toEqual({ winner: "Ebony", reason: "Left" })
  expect(over.deadline).toBeNull()
})

test("nobody wins a match that both have left", () => {
  const room = disconnect(disconnect(playing(), "Ivory", T0), "Ebony", T0)
  expect(tick(room, T0 + AWAY, SEED)!.room.result)
    .toEqual({ winner: null, reason: "Left" })
})

test("resigning loses the match, and a rematch swaps who kicks off", () => {
  const over = send(playing(), "Ivory", ClientMessage.Resign())!.room
  expect(over.result).toEqual({ winner: "Ebony", reason: "Resigned" })
  expect(order(over, "Ivory", run)).toBeNull()

  const asked = send(over, "Ivory", ClientMessage.Rematch())!.room
  expect(asked.phase).toBe("Over")
  // A wish goes with the player who made it.
  expect(disconnect(asked, "Ivory", T0).rematch.Ivory).toBe(false)
  const again = send(asked, "Ebony", ClientMessage.Rematch())!.room
  expect(again).toMatchObject({ phase: "Playing", round: 2, result: null })
  expect(again.match.side).toBe("Ebony")
  expect(again.seq).toBeGreaterThan(over.seq)
})

test("an invitation can be taken back, and runs out after an hour", () => {
  const room = waiting()
  expect(nextAlarm(room)).toBe(T0 + 3_600_000)
  expect(isExpired(room, T0 + 3_600_000 - 1)).toBe(false)
  expect(isExpired(room, T0 + 3_600_000)).toBe(true)
  const cancelled = send(room, "Ivory", ClientMessage.Resign())!.room
  expect(isExpired(cancelled, T0 + 1)).toBe(true)
})

test("players are told neither the dice nor each other's token", () => {
  const moved = order(playing(), "Ivory", run)!
  const told = messageFor(moved.room, "Ebony", T0, {
    played: moved.played,
    refused: false
  })
  expect(told.match.seed).toBe(0)
  expect(Object.keys(told).toSorted()).toEqual(
    ["awayLeft", "match", "played", "refused", "status", "turnLeft"]
  )
  expect(JSON.stringify(told)).not.toContain("token")
})

test("a match left to the clock plays itself out to a result", () => {
  let room = playing()
  let now = T0
  for (let steps = 0; room.phase === "Playing"; steps++) {
    expect(steps).toBeLessThan(200)
    now = nextAlarm(room)!
    room = tick(room, now, steps + 1)!.room
  }
  expect(room.result?.reason).toBe("Played")
  expect(room.result?.winner).not.toBeNull()
  expect(pieceById(room.match, "Ivory/striker")).toBeDefined()
})
