import { Schema } from "effect"
import { opponent, Side } from "../domain/Board.ts"
import {
  Match,
  matchWinner,
  newMatch,
  Pace,
  PenaltyDirection
} from "../domain/Match.ts"
import { playSeeded, Step } from "../domain/Rules.ts"
import {
  AWAY_SECONDS,
  BREAK_SECONDS,
  type ClientMessage,
  Phase,
  restarter,
  Result,
  type ServerMessage,
  TURN_SECONDS
} from "./Protocol.ts"

/**
 * An online match as the server keeps it. Everything here is a pure function of
 * the room, the time and a seed, and `server/worker.ts` gives it those.
 */

const WAITING_MS = 60 * 60_000
const OVER_MS = 30 * 60_000

const RoomSeat = Schema.Struct({
  token: Schema.String,
  /** When the player was last here, or `null` while they are. */
  awaySince: Schema.NullOr(Schema.Number)
})

const both = <S extends Schema.Constraint>(schema: S) =>
  Schema.Struct({ Ivory: schema, Ebony: schema })

export const Room = Schema.Struct({
  code: Schema.String,
  pace: Pace,
  phase: Phase,
  round: Schema.Number,
  seq: Schema.Number,
  seats: both(Schema.NullOr(RoomSeat)),
  /** Its seed is 0 between orders, so there are no dice to give away. */
  match: Match,
  /** Boards to step back to. Emptied by every roll of the dice. */
  past: Schema.Array(Match),
  picks: both(Schema.NullOr(PenaltyDirection)),
  rematch: both(Schema.Boolean),
  result: Schema.NullOr(Result),
  /** When the clock gives an order for whoever hasn't. */
  deadline: Schema.NullOr(Schema.Number),
  /** When a room with no match in it is cleared away. */
  expiresAt: Schema.NullOr(Schema.Number)
})
export type Room = typeof Room.Type

type Played = NonNullable<ServerMessage["played"]>

export interface Change {
  readonly room: Room
  readonly played: Played | null
}

const sides = Side.literals
const noPicks = { Ivory: null, Ebony: null }

export const newRoom = (options: {
  readonly code: string
  readonly token: string
  readonly pace: Pace
  readonly now: number
}): Room => ({
  code: options.code,
  pace: options.pace,
  phase: "Waiting",
  round: 0,
  seq: 0,
  seats: {
    Ivory: { token: options.token, awaySince: options.now },
    Ebony: null
  },
  match: newMatch({ seed: 0, pace: options.pace }),
  past: [],
  picks: noPicks,
  rematch: { Ivory: false, Ebony: false },
  result: null,
  deadline: null,
  expiresAt: options.now + WAITING_MS
})

/** Takes the free seat, or answers `null` when there is none. */
export const join = (room: Room, token: string, now: number): Room | null =>
  room.seats.Ebony !== null || room.phase !== "Waiting" ? null : {
    ...room,
    seats: { ...room.seats, Ebony: { token, awaySince: now } }
  }

export const sideOf = (room: Room, token: string): Side | undefined =>
  sides.find((side) => room.seats[side]?.token === token)

export const isHere = (room: Room, side: Side): boolean =>
  room.seats[side] !== null && room.seats[side].awaySince === null

const secondsFor = (match: Match): number =>
  restarter(match) === null ? TURN_SECONDS : BREAK_SECONDS

/** Names what is being waited for. A new clock starts when it changes. */
const stageOf = ({ penalties, status, turn }: Match): string =>
  `${turn}/${status._tag}/${penalties.kicks.length}`

const kickOffIn = (room: Room, firstKickOff: Side, now: number): Room => ({
  ...room,
  phase: "Playing",
  round: room.round + 1,
  seq: room.seq + 1,
  match: newMatch({ seed: 0, pace: room.pace, firstKickOff }),
  past: [],
  picks: noPicks,
  rematch: { Ivory: false, Ebony: false },
  result: null,
  deadline: now + TURN_SECONDS * 1000,
  expiresAt: null
})

const finish = (room: Room, result: Result, now: number): Room => ({
  ...room,
  phase: "Over",
  past: [],
  picks: noPicks,
  result,
  deadline: null,
  expiresAt: now + OVER_MS
})

/** The first match waits until both players are looking at it. */
export const connect = (room: Room, side: Side, now: number): Room => {
  const seat = room.seats[side]
  if (seat === null) return room
  const next = {
    ...room,
    seats: { ...room.seats, [side]: { ...seat, awaySince: null } }
  }
  return next.phase === "Waiting" && sides.every((side) => isHere(next, side))
    ? kickOffIn(next, "Ivory", now)
    : next
}

/** `since` is when the player was last heard from, which may be a while ago. */
export const disconnect = (room: Room, side: Side, since: number): Room => {
  const seat = room.seats[side]
  return seat === null || seat.awaySince !== null ? room : {
    ...room,
    seats: { ...room.seats, [side]: { ...seat, awaySince: since } },
    // Nobody should be dropped into a rematch they are not there for.
    rematch: { ...room.rematch, [side]: false }
  }
}

/** Plays a step with new dice, or answers `null` when the rules forbid it. */
const playStep = (
  room: Room,
  step: Step,
  by: Side | null,
  now: number,
  seed: number
): Change | null => {
  let result: ReturnType<typeof playSeeded>
  try {
    result = playSeeded({ ...room.match, seed }, step)
  } catch {
    return null
  }
  const match = { ...result.match, seed: 0 }
  const sameStage = stageOf(match) === stageOf(room.match)
  const next: Room = {
    ...room,
    seq: room.seq + 1,
    match,
    past: sameStage && !result.rolled ? [...room.past, room.match] : [],
    picks: noPicks,
    deadline: sameStage ? room.deadline : now + secondsFor(match) * 1000
  }
  return {
    room: match.status._tag === "FullTime"
      ? finish(next, { winner: matchWinner(match), reason: "Played" }, now)
      : next,
    played: { by, step, events: result.events, rolled: result.rolled }
  }
}

const takePenalty = (
  room: Room,
  by: Side | null,
  now: number,
  seed: number
): Change | null =>
  playStep(
    room,
    Step.Penalty({
      shot: room.picks[room.match.side],
      save: room.picks[opponent(room.match.side)]
    }),
    by,
    now,
    seed
  )

/** What a player's message does to the room, or `null` when it does nothing. */
export const receive = (
  room: Room,
  side: Side,
  message: ClientMessage,
  now: number,
  seed: number
): Change | null => {
  const { match } = room
  switch (message._tag) {
    case "Order": {
      const { step } = message
      if (room.phase !== "Playing" || message.seq !== room.seq) return null
      const allowed = step._tag === "Resume"
        ? restarter(match) === side
        : step._tag !== "Penalty" && match.status._tag === "Playing" &&
          match.side === side
      return allowed ? playStep(room, step, side, now, seed) : null
    }
    case "Undo": {
      const before = room.past.at(-1)
      return room.phase !== "Playing" || message.seq !== room.seq ||
          match.side !== side || before === undefined
        ? null
        : {
          room: {
            ...room,
            seq: room.seq + 1,
            match: before,
            past: room.past.slice(0, -1)
          },
          played: null
        }
    }
    case "PickPenalty": {
      if (
        room.phase !== "Playing" || message.seq !== room.seq ||
        match.status._tag !== "Penalties" || room.picks[side] !== null
      ) return null
      const next = {
        ...room,
        picks: { ...room.picks, [side]: message.direction }
      }
      return next.picks[opponent(side)] === null
        ? { room: next, played: null }
        : takePenalty(next, side, now, seed)
    }
    case "Resign":
      return room.phase === "Over" ? null : {
        room: room.phase === "Waiting"
          ? { ...room, expiresAt: now }
          : finish(room, { winner: opponent(side), reason: "Resigned" }, now),
        played: null
      }
    case "Rematch": {
      if (room.phase !== "Over" || room.rematch[side]) return null
      const next = { ...room, rematch: { ...room.rematch, [side]: true } }
      return {
        room: next.rematch[opponent(side)]
          ? kickOffIn(next, opponent(match.firstKickOff), now)
          : next,
        played: null
      }
    }
  }
}

const awayUntil = (room: Room, side: Side): number | null => {
  const since = room.seats[side]?.awaySince ?? null
  return room.phase !== "Playing" || since === null
    ? null
    : since + AWAY_SECONDS * 1000
}

export const isExpired = (room: Room, now: number): boolean =>
  room.expiresAt !== null && room.expiresAt <= now

/**
 * Does the next thing that time alone brings about, or answers `null` when
 * nothing is due. The turn clock keeps running for a player who is away.
 */
export const tick = (room: Room, now: number, seed: number): Change | null => {
  if (room.phase !== "Playing") return null
  const gone = sides.filter((side) => {
    const until = awayUntil(room, side)
    return until !== null && until <= now
  })
  if (gone.length > 0) {
    return {
      room: finish(room, {
        winner: gone.length === 1 ? opponent(gone[0]!) : null,
        reason: "Left"
      }, now),
      played: null
    }
  }
  if (room.deadline === null || room.deadline > now) return null
  switch (room.match.status._tag) {
    case "Playing":
      return playStep(room, Step.EndTurn(), null, now, seed)
    case "Penalties":
      return takePenalty(room, null, now, seed)
    default:
      return playStep(room, Step.Resume(), null, now, seed)
  }
}

/** When `tick` or `isExpired` next has something to say. */
export const nextAlarm = (room: Room): number | null => {
  const times = [
    room.deadline,
    room.expiresAt,
    ...sides.map((side) => awayUntil(room, side))
  ].filter((time) => time !== null)
  return times.length === 0 ? null : Math.min(...times)
}

/** The room as one player may see it: no tokens, and no peeking at penalties. */
export const messageFor = (
  room: Room,
  side: Side,
  now: number,
  options: { readonly played: Played | null; readonly refused: boolean }
): ServerMessage => {
  const other = opponent(side)
  const until = awayUntil(room, other)
  return {
    status: {
      phase: room.phase,
      seq: room.seq,
      round: room.round,
      canUndo: room.match.side === side && room.past.length > 0,
      joined: room.seats[other] !== null,
      opponentHere: isHere(room, other),
      pick: room.picks[side],
      opponentPicked: room.picks[other] !== null,
      wantsRematch: room.rematch[side],
      opponentWantsRematch: room.rematch[other],
      result: room.result
    },
    match: room.match,
    played: options.played,
    refused: options.refused,
    turnLeft: room.deadline === null ? null : Math.max(0, room.deadline - now),
    awayLeft: until === null ? null : Math.max(0, until - now)
  }
}
