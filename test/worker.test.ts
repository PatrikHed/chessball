import { afterAll, beforeAll, expect, test } from "bun:test"
import { Schema } from "effect"
import { Step } from "../src/domain/Rules.ts"
import {
  ClientMessage,
  goodbye,
  PING,
  PONG,
  PROTOCOL,
  type Refusal,
  Seat,
  ServerMessage
} from "../src/online/Protocol.ts"
import { startRooms } from "../scripts/rooms.ts"

let rooms: Awaited<ReturnType<typeof startRooms>>
beforeAll(async () => {
  rooms = await startRooms(18787)
})
afterAll(() => rooms.stop())

const post = (path: string, body?: unknown) =>
  fetch(`${rooms.url}/api/rooms${path}`, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })

const seatFrom = async (response: Response): Promise<Seat> => {
  expect(response.status).toBe(200)
  return Schema.decodeUnknownSync(Seat)(await response.json())
}

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(ServerMessage))

const enter = (seat: Pick<Seat, "code" | "token">, protocol = PROTOCOL) => {
  const socket = new WebSocket(
    `${rooms.url.replace("http", "ws")}/api/rooms/${seat.code}/socket`,
    [protocol, seat.token]
  )
  const heard: Array<string> = []
  let wake = () => {}
  socket.onmessage = ({ data }) => {
    heard.push(String(data))
    wake()
  }
  const next = async () => {
    while (heard.length === 0) {
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
    return heard.shift()!
  }
  return {
    socket,
    next,
    /** Skips news about who is there, up to a message that fits. */
    until: async (fits: (message: ServerMessage) => boolean) => {
      for (;;) {
        const message = decode(await next())
        if (fits(message)) return message
      }
    },
    dismissed: async (reason: Refusal) => {
      while (await next() !== goodbye(reason));
      socket.close()
    },
    send: (message: ClientMessage) => socket.send(JSON.stringify(message))
  }
}

const isPlaying = ({ status }: ServerMessage) => status.phase === "Playing"

const startMatch = async () => {
  const ivory = await seatFrom(await post("", { pace: "Blitz" }))
  const ebony = await seatFrom(await post(`/${ivory.code}/join`))
  const one = enter(ivory)
  await one.until(({ status }) => status.phase === "Waiting")
  const two = enter(ebony)
  const [first, second] = await Promise.all([
    one.until(isPlaying),
    two.until(isPlaying)
  ])
  return { ivory, ebony, one, two, first, second }
}

test.concurrent("two players meet, and each hears what the other does", async () => {
  const { ebony, first, ivory, one, second, two } = await startMatch()
  expect([ivory.side, ebony.side]).toEqual(["Ivory", "Ebony"])
  expect(ebony.pace).toBe("Blitz")
  expect(ebony.token).not.toBe(ivory.token)
  expect(first.turnLeft).toBeGreaterThan(25_000)

  const step = Step.Move({ id: "Ivory/striker", to: { x: 7, y: 6 } })
  const order = ClientMessage.Order({ seq: first.status.seq, step })
  // It isn't Ebony's turn, whatever Ebony says.
  two.send(order)
  expect(await two.until(({ refused }) => refused)).toMatchObject({
    played: null,
    status: { seq: second.status.seq }
  })
  one.send(order)
  for (const player of [one, two]) {
    const { match, played } = await player.until(({ played }) => played !== null)
    expect(played).toMatchObject({ by: "Ivory", step })
    expect(match.orders).toBe(4)
  }

  one.socket.send(PING)
  expect(await one.next()).toBe(PONG)
  one.socket.send("not a message")
  await one.until(({ refused }) => refused)

  two.send(ClientMessage.Resign())
  const over = await one.until(({ status }) => status.phase === "Over")
  expect(over.status.result).toEqual({ winner: "Ivory", reason: "Resigned" })
  one.socket.close()
  two.socket.close()
})

test.concurrent("a player who drops out can come back to the same match", async () => {
  const { ebony, first, one, two } = await startMatch()
  two.socket.close()
  const alone = await one.until(({ status }) => !status.opponentHere)
  expect(alone.awayLeft).toBeGreaterThan(115_000)
  one.send(ClientMessage.Order({ seq: first.status.seq, step: Step.EndTurn() }))
  await one.until(({ played }) => played !== null)

  const back = enter(ebony)
  const { awayLeft, match, status } = await back.until(isPlaying)
  expect(match.side).toBe("Ebony")
  expect(status.seq).toBe(first.status.seq + 1)
  expect(awayLeft).toBeNull()
  expect((await one.until(({ status }) => status.opponentHere)).awayLeft)
    .toBeNull()

  // The same seat in a second tab takes over from the first.
  const again = enter(ebony)
  await back.dismissed("Replaced")
  expect((await again.until(isPlaying)).status.seq).toBe(status.seq)
  one.socket.close()
  again.socket.close()
})

test.concurrent("a room turns away strangers, a third player and old pages", async () => {
  const { ivory, one, two } = await startMatch()
  expect((await post(`/${ivory.code}/join`)).status).toBe(409)
  expect((await post("/zzzzzzzzzz/join")).status).toBe(404)
  expect((await post("/nope/join")).status).toBe(404)
  expect((await post("", { pace: "Endless" })).status).toBe(400)
  await enter({ code: ivory.code, token: "guess" }).dismissed("Gone")
  await enter(ivory, "chessball.0").dismissed("Outdated")
  one.socket.close()
  two.socket.close()
})

test.concurrent("an invitation that is taken back can't be used", async () => {
  const seat = await seatFrom(await post("", { pace: "Rapid" }))
  const host = enter(seat)
  await host.until(({ status }) => status.phase === "Waiting")
  host.send(ClientMessage.Resign())
  await host.dismissed("Gone")
  expect((await post(`/${seat.code}/join`)).status).toBe(404)
})

test.concurrent("the clock ends a turn that nobody ends", async () => {
  const { one, two } = await startMatch()
  const started = Date.now()
  const { played } = await two.until(({ played }) => played !== null)
  expect(played).toMatchObject({ by: null, step: { _tag: "EndTurn" } })
  const waited = Date.now() - started
  expect(waited).toBeGreaterThan(29_000)
  expect(waited).toBeLessThan(32_000)
  one.socket.close()
  two.socket.close()
}, 40_000)
