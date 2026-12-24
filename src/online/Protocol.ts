import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import { opponent, Side } from "../domain/Board.ts"
import { Match, Pace, PenaltyDirection } from "../domain/Match.ts"
import { MatchEvent, Step } from "../domain/Rules.ts"

/**
 * What the browser and the match room agree on. Raise the number when a message
 * or a rule of the game changes: a page from before the change is then asked to
 * reload, where it would otherwise disagree with the room about the board.
 */
export const PROTOCOL = "chessball.1"

/** How long a side has for a turn, or for picking where a penalty goes. */
export const TURN_SECONDS = 30
/** How long a goal or half-time stays up when nobody kicks off. */
export const BREAK_SECONDS = 15
/** How long a player who lost the connection has to come back. */
export const AWAY_SECONDS = 120

/** How often a browser says it is still there. */
export const PING_SECONDS = 15
export const PING = "ping"
export const PONG = "pong"

/**
 * Why the room closes a connection for good, so that there is no point in
 * retrying. It is the last message sent, as closing alone can take a while to
 * get through.
 */
export const Refusal = Schema.Literals(["Outdated", "Replaced", "Gone"])
export type Refusal = typeof Refusal.Type

export const goodbye = (reason: Refusal): string => `bye:${reason}`
export const refusalIn = (text: string): Refusal | undefined =>
  Refusal.literals.find((reason) => goodbye(reason) === text)

/** Letters and digits that can't be mistaken for each other. */
export const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
export const CODE_LENGTH = 10
export const isRoomCode = (code: string): boolean =>
  code.length === CODE_LENGTH &&
  [...code].every((letter) => CODE_ALPHABET.includes(letter))

/** A player's place in a match. Whoever has the token is that player. */
export const Seat = Schema.Struct({
  code: Schema.String,
  token: Schema.String,
  side: Side,
  pace: Pace
})
export type Seat = typeof Seat.Type

export const NewRoom = Schema.Struct({ pace: Pace })

export const ClientMessage = UiSchema.TaggedEnum({
  /** `seq` is the board the order was given on. A late or repeated one is refused. */
  Order: { seq: Schema.Number, step: Step },
  Undo: { seq: Schema.Number },
  PickPenalty: { seq: Schema.Number, direction: PenaltyDirection },
  /** Before the friend has come, this takes the invitation back. */
  Resign: {},
  Rematch: {}
})
export type ClientMessage = typeof ClientMessage.Type

export const Phase = Schema.Literals(["Waiting", "Playing", "Over"])
export type Phase = typeof Phase.Type

export const Result = Schema.Struct({
  /** Nobody wins a match that both players left. */
  winner: Schema.NullOr(Side),
  reason: Schema.Literals(["Played", "Resigned", "Left"])
})
export type Result = typeof Result.Type

/** Everything about the room but the board, as one player may see it. */
export const RoomStatus = Schema.Struct({
  phase: Phase,
  /** Counts every change to the board. */
  seq: Schema.Number,
  /** Counts the matches in this room, from 0 while waiting for the first. */
  round: Schema.Number,
  canUndo: Schema.Boolean,
  /** Whether the other seat is taken. */
  joined: Schema.Boolean,
  opponentHere: Schema.Boolean,
  pick: Schema.NullOr(PenaltyDirection),
  opponentPicked: Schema.Boolean,
  wantsRematch: Schema.Boolean,
  opponentWantsRematch: Schema.Boolean,
  result: Schema.NullOr(Result)
})
export type RoomStatus = typeof RoomStatus.Type

export const ServerMessage = Schema.Struct({
  status: RoomStatus,
  /** The seed is always 0. The room rolls new dice for every order. */
  match: Match,
  /** The order that led to this board, unless it was reached some other way. */
  played: Schema.NullOr(Schema.Struct({
    /** `null` when the clock gave the order. */
    by: Schema.NullOr(Side),
    step: Step,
    events: Schema.Array(MatchEvent),
    rolled: Schema.Boolean
  })),
  /** The message this answers changed nothing. */
  refused: Schema.Boolean,
  /** Milliseconds left of the turn, so that the clocks needn't agree. */
  turnLeft: Schema.NullOr(Schema.Number),
  /** Milliseconds the other player has left to come back. */
  awayLeft: Schema.NullOr(Schema.Number)
})
export type ServerMessage = typeof ServerMessage.Type

/** Who restarts play after a goal or half-time: the side about to kick off. */
export const restarter = (match: Match): Side | null =>
  match.status._tag === "Scored"
    ? opponent(match.status.side)
    : match.status._tag === "HalfTime"
    ? opponent(match.firstKickOff)
    : null
