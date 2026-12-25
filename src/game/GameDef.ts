import { UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { Side, Tile } from "../domain/Board.ts"
import { Match, Pace, PenaltyDirection, PenaltyKick } from "../domain/Match.ts"
import { Piece } from "../domain/Piece.ts"
import { ManagerId } from "../domain/Managers.ts"
import { Level } from "../domain/Rival.ts"
import { RivalryRecord } from "../domain/Rivalry.ts"
import { MatchEvent, Step } from "../domain/Rules.ts"
import { Scorebook, Tallies } from "../domain/Scorebook.ts"
import {
  Refusal,
  RoomStatus,
  Seat,
  ServerMessage
} from "../online/Protocol.ts"

/**
 * Who plays Ebony: the computer at some level, a friend on this screen, or one
 * of two people who each have their own.
 */
export const Opponent = Schema.Literals([...Level.literals, "Friend", "Online"])
export type Opponent = typeof Opponent.Type

export const CareerProps = Schema.Struct({
  round: Schema.Number,
  rounds: Schema.Number,
  squad: Schema.Array(Piece),
  orders: Schema.Number,
  substitution: Schema.Boolean,
  opponentSquad: Schema.Array(Piece),
  opponentOrders: Schema.Number
})

export const GameProps = Schema.Struct({
  opponent: Opponent,
  pace: Pace,
  seed: Schema.Number,
  muted: Schema.Boolean,
  /** Matchday intro, goal show, lower thirds and crowd momentum. */
  broadcast: Schema.optionalKey(Schema.Boolean),
  career: Schema.optionalKey(CareerProps),
  /** The named Ebony manager, when one is in the dugout. */
  manager: Schema.optionalKey(ManagerId),
  /** How earlier meetings with that manager went. */
  record: Schema.optionalKey(RivalryRecord),
  /** This player's place in an online match. */
  seat: Schema.optionalKey(Seat)
})

/** An online match, as far as this screen has heard. */
export const Online = Schema.Struct({
  side: Side,
  code: Schema.String,
  connected: Schema.Boolean,
  /** Set once the room won't have this page any more. */
  refused: Schema.NullOr(Refusal),
  /** `null` until the room has been heard from. */
  status: Schema.NullOr(RoomStatus),
  /**
   * An order the room hasn't answered yet. One that no dice decide is
   * `foreseen`: it is already on the board.
   */
  pending: Schema.NullOr(Schema.Struct({ foreseen: Schema.Boolean })),
  /** When the turn runs out, and when a missing opponent has lost. */
  deadline: Schema.NullOr(Schema.Number),
  awayUntil: Schema.NullOr(Schema.Number),
  now: Schema.Number,
  /** Asked to leave, and not yet sure about resigning. */
  leaving: Schema.Boolean,
  copied: Schema.Boolean
})
export type Online = typeof Online.Type

const LogEntry = Schema.Struct({
  id: Schema.Number,
  minute: Schema.Number,
  side: Side,
  text: Schema.String,
  tone: Schema.Literals(["plain", "clash", "goal", "whistle", "rival"]),
  kicker: Schema.optionalKey(Schema.String),
  piece: Schema.optionalKey(Schema.String)
})
export type LogEntry = typeof LogEntry.Type

export const ActionKind = Schema.Literals([
  "Move",
  "Pass",
  "Shoot",
  "Tackle",
  "Swap",
  "Clear",
  "Rally"
])
export type ActionKind = typeof ActionKind.Type

export const ActionOutcome = Schema.Literals([
  "Done",
  "Passed",
  "Loose",
  "Intercepted",
  "Scored",
  "Saved",
  "Blocked",
  "Missed",
  "Stole",
  "KnockedDown",
  "Dodged"
])
export type ActionOutcome = typeof ActionOutcome.Type

export const MoveRoute = Schema.Literals([
  "Run",
  "SideStep",
  "BackStep",
  "CheckersJump"
])
export type MoveRoute = typeof MoveRoute.Type

export const MoveTrait = Schema.Literals([
  "Extended",
  "ExtraAction",
  "Promoted"
])
export type MoveTrait = typeof MoveTrait.Type

export const GameAction = Schema.Struct({
  id: Schema.Number,
  kind: ActionKind,
  side: Side,
  by: Schema.NullOr(Schema.String),
  on: Schema.NullOr(Schema.String),
  from: Tile,
  to: Tile,
  outcome: ActionOutcome,
  route: MoveRoute,
  via: Schema.NullOr(Tile),
  jumped: Schema.NullOr(Schema.String),
  traits: Schema.Array(MoveTrait),
  carried: Schema.Boolean,
  /** The player's hand already took the piece there, so a run needs no replay. */
  dragged: Schema.Boolean
})
export type GameAction = typeof GameAction.Type

export const GameModel = Schema.Struct({
  match: Match,
  /** Who has done what this match. */
  book: Scorebook,
  selected: Schema.NullOr(Schema.String),
  /** The opponent piece whose danger squares are on show. */
  inspected: Schema.NullOr(Schema.String),
  /** The piece held by the mouse or a finger. A plain click holds one briefly. */
  dragging: Schema.NullOr(Schema.String),
  /** The square under the mouse or the keyboard cursor, goal mouths included. */
  cursor: Schema.NullOr(Tile),
  aim: Schema.Literals(["Run", "Pass"]),
  /** Boards to step back to. Emptied by every roll of the dice. */
  past: Schema.Array(Schema.Struct({ match: Match, book: Scorebook })),
  log: Schema.Array(LogEntry),
  /** The latest roll, shown over the pitch until the next order. */
  headline: Schema.NullOr(LogEntry),
  /** The last order, kept so the pitch can animate it. */
  action: Schema.NullOr(GameAction),
  /**
   * The penalty being watched. The match takes `step` only once the ball has
   * landed, so the score and the commentary don't give the result away.
   */
  kick: Schema.NullOr(Schema.Struct({
    step: Step,
    result: PenaltyKick,
    played: Schema.Struct({
      match: Match,
      events: Schema.Array(MatchEvent),
      rolled: Schema.Boolean
    })
  })),
  /** `null` when everyone plays on this screen. */
  online: Schema.NullOr(Online),
  /** The matchday intro is up, before the first turn. */
  intro: Schema.Boolean,
  showRules: Schema.Boolean,
  /** The pre-match scouting report is still on show. */
  briefing: Schema.Boolean,
  substituting: Schema.Boolean,
  substituteFirst: Schema.NullOr(Schema.String)
})
export type GameModel = typeof GameModel.Type

export const Direction = Schema.Literals(["Up", "Down", "Left", "Right"])
export type Direction = typeof Direction.Type

export const GameMessage = UiSchema.TaggedEnum({
  HoveredTile: { tile: Tile },
  LeftPitch: {},
  ClickedTile: { tile: Tile },
  PressedTile: { tile: Tile },
  ReleasedOnTile: { tile: Tile },
  CancelledDrag: {},
  PressedArrow: { direction: Direction },
  PressedEscape: {},
  StartedMatch: {},
  RequestedNextPiece: {},
  PickedAim: { aim: GameModel.fields.aim },
  PickedPenaltyDirection: { direction: PenaltyDirection },
  KickSettled: {},
  RequestedAimSwap: {},
  RequestedUndo: {},
  RequestedEndTurn: {},
  RequestedRestart: {},
  RequestedSubstitute: {},
  RequestedRally: { id: Schema.String },
  RequestedClear: { id: Schema.String },
  DismissedBriefing: {},
  ToggledSound: {},
  OpenedRules: {},
  ClosedRules: {},
  ClickedLeave: {},
  ChoseRivalOrder: { step: Step },
  ReceivedUpdate: { update: ServerMessage, at: Schema.Number },
  LostRoom: {},
  RefusedByRoom: { reason: Refusal },
  Ticked: { now: Schema.Number },
  ClickedResign: {},
  ClickedPlayOn: {},
  ClickedCopyLink: {},
  SucceededCopyLink: {},
  ClickedReload: {},
  CompletedFocusPitch: {}
})

export const GameEvents = UiSchema.TaggedEnum({
  Left: {},
  CareerFinished: { won: Schema.Boolean, tallies: Tallies },
  RivalrySettled: {
    manager: ManagerId,
    won: Schema.Boolean,
    goalsFor: Schema.Number,
    goalsAgainst: Schema.Number
  },
  /** Whoever mounts the match remembers the choice and passes it as `muted`. */
  ToggledSound: {}
})

export const GameDef = Html.component({
  name: "Game",
  props: GameProps,
  model: GameModel,
  message: GameMessage,
  events: GameEvents
})

export const PitchRef = Html.ref("Pitch", "div")
