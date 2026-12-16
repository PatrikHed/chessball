import { UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { Side, Tile } from "../domain/Board.ts"
import { Match, Pace } from "../domain/Match.ts"
import { Level } from "../domain/Rival.ts"
import { Step } from "../domain/Rules.ts"

/** Who plays Ebony: the computer at some level, or a friend on this screen. */
export const Opponent = Schema.Literals([...Level.literals, "Friend"])
export type Opponent = typeof Opponent.Type

export const GameProps = Schema.Struct({
  opponent: Opponent,
  pace: Pace,
  seed: Schema.Number
})

const LogEntry = Schema.Struct({
  id: Schema.Number,
  minute: Schema.Number,
  side: Side,
  text: Schema.String,
  tone: Schema.Literals(["plain", "clash", "goal", "whistle"])
})
export type LogEntry = typeof LogEntry.Type

export const GameModel = Schema.Struct({
  match: Match,
  selected: Schema.NullOr(Schema.String),
  /** The square under the mouse or the keyboard cursor, goal mouths included. */
  cursor: Schema.NullOr(Tile),
  aim: Schema.Literals(["Run", "Pass"]),
  /** Boards to step back to. Emptied by every roll of the dice. */
  past: Schema.Array(Match),
  log: Schema.Array(LogEntry),
  /** The latest roll, shown over the pitch until the next order. */
  headline: Schema.NullOr(LogEntry),
  showDanger: Schema.Boolean,
  showRules: Schema.Boolean
})
export type GameModel = typeof GameModel.Type

export const Direction = Schema.Literals(["Up", "Down", "Left", "Right"])
export type Direction = typeof Direction.Type

export const GameMessage = UiSchema.TaggedEnum({
  HoveredTile: { tile: Tile },
  LeftPitch: {},
  ClickedTile: { tile: Tile },
  PressedArrow: { direction: Direction },
  PressedEscape: {},
  RequestedNextPiece: {},
  PickedAim: { aim: GameModel.fields.aim },
  RequestedAimSwap: {},
  RequestedUndo: {},
  RequestedEndTurn: {},
  RequestedRestart: {},
  ToggledDanger: {},
  OpenedRules: {},
  ClosedRules: {},
  ClickedLeave: {},
  ChoseRivalOrder: { step: Step },
  CompletedFocusPitch: {}
})

export const GameEvents = UiSchema.TaggedEnum({ Left: {} })

export const GameDef = Html.component({
  name: "Game",
  props: GameProps,
  model: GameModel,
  message: GameMessage,
  events: GameEvents
})

export const PitchRef = Html.ref("Pitch", "div")
