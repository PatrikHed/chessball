import { Effect, Option, Schema } from "effect"
import type { Pace } from "../domain/Match.ts"
import { Seat } from "./Protocol.ts"

/** Why no seat could be had. */
export const RoomProblem = Schema.Literals(["Full", "Gone", "TooMany", "Offline"])
export type RoomProblem = typeof RoomProblem.Type

const keyOf = (code: string): string => `chessball.seat.${code}`

const decodeSeat = Schema.decodeUnknownOption(Seat)
const decodeSaved = Schema.decodeUnknownOption(Schema.fromJsonString(Seat))
const isProblem = Schema.is(Schema.Struct({ reason: RoomProblem }))

/** The code in `/?match=code`, where both an invitation and a match live. */
export const matchInAddress = (): string | null =>
  typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.search).get("match")

const putInAddress = (code: string | null): void =>
  window.history.replaceState(null, "", code === null ? "/" : `/?match=${code}`)

/** The seat this browser already has in a match, so that a reload returns to it. */
export const savedSeat = (code: string): Seat | null => {
  try {
    return Option.getOrNull(decodeSaved(localStorage.getItem(keyOf(code))))
  } catch {
    return null
  }
}

const keepSeat = (seat: Seat): void => {
  putInAddress(seat.code)
  try {
    localStorage.setItem(keyOf(seat.code), JSON.stringify(seat))
  } catch {
    // Without storage the match still plays, until the page is reloaded.
  }
}

export const forgetSeat = (code: string): Effect.Effect<void> =>
  Effect.sync(() => {
    putInAddress(null)
    try {
      localStorage.removeItem(keyOf(code))
    } catch {
      // It couldn't be saved there either.
    }
  })

const takeSeat = (
  path: string,
  body?: unknown
): Effect.Effect<Seat, RoomProblem> =>
  Effect.tryPromise({
    try: async (signal): Promise<unknown> => {
      const response = await fetch(`/api/rooms${path}`, {
        method: "POST",
        signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
      return await response.json()
    },
    catch: (): RoomProblem => "Offline"
  }).pipe(
    Effect.flatMap((answer) =>
      Option.match(decodeSeat(answer), {
        onNone: () =>
          Effect.fail<RoomProblem>(isProblem(answer) ? answer.reason : "Offline"),
        onSome: (seat) => Effect.sync(() => keepSeat(seat)).pipe(Effect.as(seat))
      })
    )
  )

export const createRoom = (pace: Pace) => takeSeat("", { pace })
export const joinRoom = (code: string) => takeSeat(`/${code}/join`)
