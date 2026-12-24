import type * as cf from "@cloudflare/workers-types"
import { Option, Schema } from "effect"
import { Side } from "../domain/Board.ts"
import type { Pace } from "../domain/Match.ts"
import {
  ClientMessage,
  CODE_ALPHABET,
  CODE_LENGTH,
  goodbye,
  isRoomCode,
  NewRoom,
  PING,
  PING_SECONDS,
  PONG,
  PROTOCOL,
  type Refusal,
  type Seat
} from "../online/Protocol.ts"
import {
  type Change,
  connect,
  disconnect,
  isExpired,
  isHere,
  join,
  messageFor,
  newRoom,
  nextAlarm,
  receive,
  Room,
  sideOf,
  tick
} from "../online/Room.ts"

interface Env {
  readonly ASSETS?: cf.Fetcher
  readonly ROOMS: cf.DurableObjectNamespace
  /** Cloudflare's rate limiter. The local server has none. */
  readonly LIMITER?: cf.RateLimit
}

// The browser's types stand in for these everywhere else in the project.
const { WebSocketPair, WebSocketRequestResponsePair } =
  globalThis as unknown as {
    readonly WebSocketPair: new() => { readonly 0: WebSocket; readonly 1: cf.WebSocket }
    readonly WebSocketRequestResponsePair:
      typeof cf.WebSocketRequestResponsePair
  }

const problem = (status: number, reason: string): Response =>
  Response.json({ reason }, { status })

/** No number under 256 divides evenly by the alphabet, so odd bytes are skipped. */
const drawCode = (): string => {
  const limit = 256 - 256 % CODE_ALPHABET.length
  let code = ""
  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH))) {
      if (byte < limit && code.length < CODE_LENGTH) {
        code += CODE_ALPHABET[byte % CODE_ALPHABET.length]
      }
    }
  }
  return code
}

const dismiss = (ws: cf.WebSocket, reason: Refusal) => {
  ws.send(goodbye(reason))
  ws.close(1000, reason)
}

const drawSeed = (): number => crypto.getRandomValues(new Int32Array(1))[0]!

const readPace = async (request: Request): Promise<Pace | null> => {
  const body: unknown = await request.json().catch(() => null)
  return Option.match(Schema.decodeUnknownOption(NewRoom)(body), {
    onNone: () => null,
    onSome: ({ pace }) => pace
  })
}

/**
 * The site is static files. Only `/api` comes here, to be passed on to the match
 * room it is about.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith("/api/")) {
      return env.ASSETS === undefined
        ? problem(404, "NotFound")
        : await env.ASSETS.fetch(request.url) as unknown as Response
    }
    const key = request.headers.get("cf-connecting-ip") ?? "unknown"
    if (env.LIMITER !== undefined && !(await env.LIMITER.limit({ key })).success) {
      return problem(429, "TooMany")
    }
    const ask = (code: string, forwarded: Request) =>
      env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(
        forwarded as unknown as cf.Request
      ) as unknown as Promise<Response>

    if (pathname === "/api/rooms" && request.method === "POST") {
      const pace = await readPace(request)
      if (pace === null) return problem(400, "BadRequest")
      const code = drawCode()
      return ask(
        code,
        new Request(`https://room/create/${code}/${pace}`, { method: "POST" })
      )
    }
    const [, code, action] =
      /^\/api\/rooms\/([^/]+)\/(join|socket)$/.exec(pathname) ?? []
    if (code === undefined || !isRoomCode(code)) return problem(404, "Gone")
    if (action === "join" && request.method === "POST") {
      return ask(code, new Request("https://room/join", { method: "POST" }))
    }
    if (
      action === "socket" &&
      request.headers.get("upgrade")?.toLowerCase() === "websocket"
    ) return ask(code, new Request("https://room/socket", request))
    return problem(405, "BadRequest")
  }
}

const Attachment = Schema.Struct({ side: Side, since: Schema.Number })
const decodeAttachment = Schema.decodeUnknownOption(Attachment)
const decodeRoom = Schema.decodeUnknownOption(Room)
const decodeMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(ClientMessage)
)

const OPEN = 1
const MAX_MESSAGE = 1000
const MAX_MESSAGES_PER_SECOND = 20
/** A browser may ping once a minute from a tab in the background. */
const SILENT_MS = 60_000 + PING_SECONDS * 1000

/**
 * One online match. Cloudflare runs one of these per room code and hands it one
 * event at a time. It can be put to sleep between them, so the room is saved
 * after every change, and an alarm wakes it when a clock runs out.
 */
export class MatchRoom {
  private room: Room | null = null
  private loaded = false
  private readonly traffic = new WeakMap<
    cf.WebSocket,
    { second: number; count: number }
  >()
  private readonly ctx: cf.DurableObjectState

  constructor(ctx: cf.DurableObjectState) {
    this.ctx = ctx
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
  }

  async fetch(request: Request): Promise<Response> {
    const [, action, code, pace] = new URL(request.url).pathname.split("/")
    await this.catchUp()
    const now = Date.now()
    switch (action) {
      case "create": {
        if (this.room !== null) return problem(409, "Taken")
        const token = crypto.randomUUID()
        const room = newRoom({ code: code!, pace: pace as Pace, token, now })
        await this.save(room)
        return this.seat(room, token, "Ivory")
      }
      case "join": {
        if (this.room === null) return problem(404, "Gone")
        const token = crypto.randomUUID()
        const room = join(this.room, token, now)
        if (room === null) return problem(409, "Full")
        await this.commit({ room, played: null })
        return this.seat(room, token, "Ebony")
      }
      default:
        return this.open(request)
    }
  }

  async webSocketMessage(ws: cf.WebSocket, data: string | ArrayBuffer) {
    if (
      typeof data !== "string" || data.length > MAX_MESSAGE || this.isFlooding(ws)
    ) return ws.close(1008, "Too much")
    await this.catchUp()
    const side = this.sideFor(ws)
    if (this.room === null || side === undefined || ws.readyState !== OPEN) return
    const message = decodeMessage(data)
    const change = Option.isNone(message)
      ? null
      : receive(this.room, side, message.value, Date.now(), drawSeed())
    if (change === null) {
      return this.tell(ws, side, { played: null, refused: true })
    }
    await this.commit(change)
    // Taking an invitation back leaves a room that is already out of date.
    await this.catchUp()
  }

  async webSocketClose(ws: cf.WebSocket) {
    await this.lost(ws)
  }

  async webSocketError(ws: cf.WebSocket) {
    await this.lost(ws)
  }

  async alarm() {
    await this.catchUp()
    // An early alarm or a silent player leaves the next one to be set again.
    await this.setAlarm()
  }

  private seat(room: Room, token: string, side: Side): Response {
    return Response.json(
      { code: room.code, token, side, pace: room.pace } satisfies Seat
    )
  }

  /** The token comes as a subprotocol, which keeps it out of the address. */
  private async open(request: Request): Promise<Response> {
    const [protocol, token] = (request.headers.get("sec-websocket-protocol") ?? "")
      .split(",").map((part) => part.trim())
    const { 0: client, 1: server } = new WebSocketPair()
    // A browser can't read why an upgrade failed, so a refusal opens and closes.
    const answer = () =>
      new Response(null, {
        status: 101,
        webSocket: client,
        headers: { "sec-websocket-protocol": protocol ?? "" }
      } as ResponseInit)
    const refuse = (reason: Refusal) => {
      server.accept()
      dismiss(server, reason)
      return answer()
    }
    if (protocol !== PROTOCOL) return refuse("Outdated")
    const side = this.room === null || token === undefined
      ? undefined
      : sideOf(this.room, token)
    if (this.room === null || side === undefined) return refuse("Gone")

    const now = Date.now()
    const earlier = this.openSockets(side)
    this.ctx.acceptWebSocket(server, [side])
    server.serializeAttachment({ side, since: now } satisfies typeof Attachment.Type)
    for (const ws of earlier) dismiss(ws, "Replaced")
    await this.commit({ room: connect(this.room, side, now), played: null })
    return answer()
  }

  private sideFor(ws: cf.WebSocket): Side | undefined {
    return Option.getOrUndefined(decodeAttachment(ws.deserializeAttachment()))
      ?.side
  }

  private openSockets(side: Side): ReadonlyArray<cf.WebSocket> {
    return this.ctx.getWebSockets(side).filter((ws) => ws.readyState === OPEN)
  }

  /** When a player was last heard from, on the latest of their connections. */
  private lastHeard(ws: cf.WebSocket): number {
    const since = Option.match(decodeAttachment(ws.deserializeAttachment()), {
      onNone: () => 0,
      onSome: ({ since }) => since
    })
    return Math.max(
      since,
      this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0
    )
  }

  private isFlooding(ws: cf.WebSocket): boolean {
    const second = Math.floor(Date.now() / 1000)
    const seen = this.traffic.get(ws)
    const count = seen?.second === second ? seen.count + 1 : 1
    this.traffic.set(ws, { second, count })
    return count > MAX_MESSAGES_PER_SECOND
  }

  private async lost(ws: cf.WebSocket) {
    const side = this.sideFor(ws)
    try {
      ws.close()
    } catch {
      // It was closed from both ends.
    }
    await this.catchUp()
    if (
      this.room === null || side === undefined ||
      this.openSockets(side).some((other) => other !== ws)
    ) return
    await this.commit({
      room: disconnect(this.room, side, Date.now()),
      played: null
    })
  }

  /** Loads the room, and brings it up to date with the clock. */
  private async catchUp() {
    if (!this.loaded) {
      // A room saved before its shape changed can't be played on.
      this.room = Option.getOrNull(decodeRoom(await this.ctx.storage.get("room")))
      this.loaded = true
    }
    const now = Date.now()
    if (this.room !== null) {
      let room = this.room
      for (const side of Side.literals) {
        const heard = this.openSockets(side).map((ws) => this.lastHeard(ws))
        const last = heard.length === 0 ? now : Math.max(...heard)
        // A phone that dies says nothing, and a deploy drops every connection.
        if (heard.length === 0 || now - last > SILENT_MS) {
          room = disconnect(room, side, last)
        } else if (!isHere(room, side)) {
          room = connect(room, side, now)
        }
      }
      if (room !== this.room) await this.commit({ room, played: null })
    }
    while (this.room !== null) {
      if (isExpired(this.room, now)) return this.clear()
      const change = tick(this.room, now, drawSeed())
      if (change === null) return
      await this.commit(change)
    }
  }

  private async clear() {
    this.room = null
    for (const side of Side.literals) {
      for (const ws of this.openSockets(side)) dismiss(ws, "Gone")
    }
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  private async setAlarm() {
    const at = this.room === null ? null : nextAlarm(this.room)
    if (at !== null) await this.ctx.storage.setAlarm(at)
  }

  private async save(room: Room) {
    this.room = room
    await this.ctx.storage.put("room", room)
    await this.setAlarm()
  }

  private async commit({ played, room }: Change) {
    await this.save(room)
    for (const side of Side.literals) {
      for (const ws of this.openSockets(side)) {
        this.tell(ws, side, { played, refused: false })
      }
    }
  }

  private tell(
    ws: cf.WebSocket,
    side: Side,
    options: Parameters<typeof messageFor>[3]
  ) {
    if (this.room === null) return
    ws.send(JSON.stringify(messageFor(this.room, side, Date.now(), options)))
  }
}
