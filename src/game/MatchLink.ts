import { Command } from "@effect/ui"
import { Context, Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import {
  ClientMessage,
  PING,
  PING_SECONDS,
  PONG,
  PROTOCOL,
  refusalIn,
  type Seat,
  ServerMessage
} from "../online/Protocol.ts"
import { GameMessage } from "./GameDef.ts"

type Place = Pick<Seat, "code" | "token">

const FIRST_RETRY = 500
const LAST_RETRY = 5000
/** How long an answer may take before the connection counts as dead. */
const PATIENCE = 5000

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(ServerMessage))

const addressOf = (code: string): string => {
  const { host, protocol } = window.location
  return `${protocol === "https:" ? "wss" : "ws"}://${host}/api/rooms/${code}/socket`
}

/** The connection to the match room. A test can put a scripted one in its place. */
export class MatchLink extends Context.Service<MatchLink, {
  /** Keeps connecting until it is closed or the room turns the player away. */
  readonly open: (place: Place) => Stream.Stream<typeof GameMessage.Type>
  /** A message sent while the connection is down is dropped. */
  readonly send: (message: ClientMessage) => Effect.Effect<void>
}>()("chessball/MatchLink") {
  static readonly layer = Layer.sync(this, () => {
    let current: WebSocket | null = null

    const connect = (place: Place, tell: (message: typeof GameMessage.Type) => void) => {
      let retry: ReturnType<typeof setTimeout> | undefined
      let attempts = 0
      /** When the room was asked for a sign of life it hasn't given yet. */
      let askedAt: number | null = null
      let done = false

      const drop = () => {
        const socket = current
        current = null
        if (socket !== null) {
          socket.onopen = socket.onmessage = socket.onclose = null
          socket.close()
        }
      }
      const dial = () => {
        clearTimeout(retry)
        drop()
        const socket = new WebSocket(addressOf(place.code), [PROTOCOL, place.token])
        current = socket
        askedAt = Date.now()
        socket.onopen = () => {
          attempts = 0
        }
        socket.onmessage = ({ data }) => {
          askedAt = null
          const text = String(data)
          if (text === PONG) return
          const reason = refusalIn(text)
          if (reason !== undefined) {
            stop()
            return tell(GameMessage.RefusedByRoom({ reason }))
          }
          const update = decode(text)
          // A message this page can't read is from a newer room.
          if (Option.isNone(update)) {
            stop()
            return tell(GameMessage.RefusedByRoom({ reason: "Outdated" }))
          }
          tell(GameMessage.ReceivedUpdate({ update: update.value, at: Date.now() }))
        }
        socket.onclose = lose
      }
      const lose = () => {
        drop()
        tell(GameMessage.LostRoom())
        const wait = Math.min(LAST_RETRY, FIRST_RETRY * 2 ** attempts++)
        retry = setTimeout(dial, wait)
      }
      // A connection can die without a word, so silence counts as losing it. The
      // pulse slows down in a hidden tab, so what counts is an unanswered ping.
      const beat = () => {
        if (current === null) return
        if (askedAt === null) {
          askedAt = Date.now()
          current.send(PING)
        } else if (Date.now() - askedAt >= PATIENCE) lose()
      }
      const pulse = setInterval(beat, PING_SECONDS * 1000)
      let check: ReturnType<typeof setTimeout> | undefined
      const wake = () => {
        if (done || document.visibilityState !== "visible") return
        if (current === null) return dial()
        beat()
        clearTimeout(check)
        check = setTimeout(beat, PATIENCE)
      }
      document.addEventListener("visibilitychange", wake)
      window.addEventListener("online", wake)

      const stop = () => {
        done = true
        clearTimeout(retry)
        clearTimeout(check)
        clearInterval(pulse)
        document.removeEventListener("visibilitychange", wake)
        window.removeEventListener("online", wake)
        drop()
      }
      dial()
      return stop
    }

    return {
      open: (place) =>
        Stream.callback<typeof GameMessage.Type>((queue) =>
          Effect.acquireRelease(
            Effect.sync(() =>
              connect(place, (message) => {
                Queue.offerUnsafe(queue, message)
              })
            ),
            (stop) => Effect.sync(stop)
          )
        ),
      send: (message) =>
        Effect.sync(() => {
          if (current?.readyState === WebSocket.OPEN) {
            current.send(JSON.stringify(message))
          }
        })
    }
  })
}

export class SendToRoom extends Command.Service<SendToRoom>()(
  "game/SendToRoom",
  { args: { message: ClientMessage } }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const link = yield* MatchLink
      return ({ message }) => link.send(message)
    })
  )
}
