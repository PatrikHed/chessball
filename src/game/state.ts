import { sameTile, type Side, type Tile } from "../domain/Board.ts"
import { type Match, newMatch, ORDERS_PER_TURN } from "../domain/Match.ts"
import { lineFor, type ManagerId, reactionFor } from "../domain/Managers.ts"
import { hasAbility, type Piece } from "../domain/Piece.ts"
import {
  holdsBall,
  type MatchEvent,
  moveRouteFor,
  pieceById,
  type Played,
  playSeeded,
  type Step
} from "../domain/Rules.ts"
import { emptyScorebook, record } from "../domain/Scorebook.ts"
import { describe } from "./commentary.ts"
import type {
  ActionOutcome,
  GameAction,
  GameModel,
  LogEntry,
  MoveTrait,
  Opponent
} from "./GameDef.ts"
import { hasOrders, type Target, targetsFor, tileKey } from "./targets.ts"
import type { Pace } from "../domain/Match.ts"

const LOG_LENGTH = 40

export const startGame = (options: {
  readonly seed: number
  readonly pace: Pace
  readonly broadcast?: boolean
  readonly squad?: ReadonlyArray<Piece>
  readonly orders?: number
  readonly substitution?: boolean
  readonly opponentSquad?: ReadonlyArray<Piece>
  readonly opponentOrders?: number
  readonly briefing?: boolean
}): GameModel => ({
  match: newMatch({
    seed: options.seed,
    pace: options.pace,
    ivoryOrders: ORDERS_PER_TURN + (options.orders ?? 0),
    ebonyOrders: ORDERS_PER_TURN + (options.opponentOrders ?? 0),
    ivorySubstitutions: options.substitution === true ? 1 : 0,
    ...(options.squad === undefined ? {} : { ivory: options.squad }),
    ...(options.opponentSquad === undefined
      ? {}
      : { ebony: options.opponentSquad })
  }),
  book: emptyScorebook,
  selected: null,
  inspected: null,
  dragging: null,
  cursor: null,
  aim: "Run",
  past: [],
  log: [],
  headline: null,
  action: null,
  kick: null,
  online: null,
  intro: options.broadcast === true,
  showRules: false,
  briefing: options.briefing === true,
  substituting: false,
  substituteFirst: null
})

/** Whether orders can be given to an online match. */
export const isLive = ({ online }: GameModel): boolean =>
  online !== null && online.connected && online.status?.phase === "Playing"

/** Whether the side to move is out of this screen's hands. */
export const isRivalTurn = (model: GameModel, rival: Opponent): boolean =>
  model.match.status._tag === "Playing" &&
  (model.online !== null
    ? model.match.side !== model.online.side || !isLive(model)
    : rival !== "Friend" && model.match.side === "Ebony")

/** The side whose view the board is drawn for: the one a person is playing. */
export const viewer = (model: GameModel, rival: Opponent): Side =>
  model.online !== null
    ? model.online.side
    : rival === "Friend"
    ? model.match.side
    : "Ivory"

export const selectedPiece = (model: GameModel): Piece | undefined =>
  model.selected === null ? undefined : pieceById(model.match, model.selected)

export const inspectedPiece = (model: GameModel): Piece | undefined =>
  model.inspected === null ? undefined : pieceById(model.match, model.inspected)

export const targetAt = (
  model: GameModel,
  tile: Tile | null
): Target | undefined => {
  const piece = selectedPiece(model)
  return piece === undefined || tile === null
    ? undefined
    : targetsFor(model.match, piece, model.aim).get(tileKey(tile))
}

export const pieceAt = (model: GameModel, tile: Tile): Piece | undefined =>
  model.match.pieces.find((piece) => sameTile(piece.tile, tile))

/** Pieces of the side to move that still have something to do. */
export const readyPieces = (model: GameModel): ReadonlyArray<Piece> =>
  model.match.pieces.filter((piece) =>
    piece.side === model.match.side && hasOrders(model.match, piece)
  )

const findEvent = <Tag extends MatchEvent["_tag"]>(
  events: ReadonlyArray<MatchEvent>,
  tag: Tag
): Extract<MatchEvent, { readonly _tag: Tag }> | undefined =>
  events.find((event) =>
    event._tag === tag
  ) as Extract<MatchEvent, { readonly _tag: Tag }> | undefined

const actionOf = (
  before: Match,
  after: Match,
  step: Step,
  events: ReadonlyArray<MatchEvent>,
  id: number,
  dragging: string | null
): GameAction | null => {
  if (step._tag === "Swap") {
    const first = pieceById(before, step.first)!
    const second = pieceById(before, step.second)!
    const promoted = findEvent(events, "Promoted")
    return {
      id,
      side: first.side,
      by: first.id,
      on: second.id,
      from: first.tile,
      to: second.tile,
      kind: "Swap",
      outcome: "Done",
      route: "Run",
      via: null,
      jumped: null,
      traits: promoted === undefined ? [] : ["Promoted"],
      carried: false,
      dragged: false
    }
  }
  if (!("id" in step)) return null
  const actor = pieceById(before, step.id)
  if (actor === undefined) return null
  const base = {
    id,
    side: actor.side,
    by: actor.id,
    from: actor.tile,
    route: "Run" as const,
    via: null,
    jumped: null,
    traits: [] as ReadonlyArray<MoveTrait>,
    carried: holdsBall(before, actor),
    dragged: actor.id === dragging
  }

  switch (step._tag) {
    case "Move": {
      const route = moveRouteFor(before, actor, step.to)
      const traits: Array<MoveTrait> = []
      if (route?.extended === true) traits.push("Extended")
      if (hasAbility(actor, "ExtraAction") && actor.ran) {
        traits.push("ExtraAction")
      }
      if (findEvent(events, "Promoted")?.by === actor.id) traits.push("Promoted")
      return {
        ...base,
        kind: "Move",
        on: null,
        to: step.to,
        outcome: "Done",
        route: route?.bonus ?? "Run",
        via: route?.via ?? null,
        jumped: route?.jumped?.id ?? null,
        traits
      }
    }
    case "Pass": {
      const intercepted = findEvent(events, "Intercepted")
      if (intercepted !== undefined) {
        const defender = pieceById(after, intercepted.by)!
        return {
          ...base,
          kind: "Pass",
          on: defender.id,
          to: defender.tile,
          outcome: "Intercepted"
        }
      }
      const passed = findEvent(events, "Passed")
      const outcome: ActionOutcome = passed === undefined ? "Loose" : "Passed"
      return {
        ...base,
        kind: "Pass",
        on: passed?.to ?? null,
        to: step.to,
        outcome
      }
    }
    case "Clear": {
      const intercepted = findEvent(events, "Intercepted")
      if (intercepted !== undefined) {
        const defender = pieceById(after, intercepted.by)!
        return {
          ...base,
          kind: "Clear",
          on: defender.id,
          to: defender.tile,
          outcome: "Intercepted"
        }
      }
      const passed = findEvent(events, "Passed")
      if (passed !== undefined) {
        return {
          ...base,
          kind: "Clear",
          on: passed.to,
          to: step.to ?? actor.tile,
          outcome: "Passed"
        }
      }
      const cleared = findEvent(events, "Cleared")
      return {
        ...base,
        kind: "Clear",
        on: null,
        to: cleared?.tile ?? step.to ?? actor.tile,
        outcome: "Loose"
      }
    }
    case "Shoot": {
      if (findEvent(events, "Scored") !== undefined) {
        return {
          ...base,
          kind: "Shoot",
          on: null,
          to: step.target,
          outcome: "Scored"
        }
      }
      const saved = findEvent(events, "Saved")
      if (saved !== undefined) {
        const keeper = pieceById(after, saved.by)!
        return {
          ...base,
          kind: "Shoot",
          on: keeper.id,
          to: keeper.tile,
          outcome: "Saved"
        }
      }
      const blocked = findEvent(events, "Blocked")
      if (blocked !== undefined) {
        const blocker = pieceById(after, blocked.by)!
        return {
          ...base,
          kind: "Shoot",
          on: blocker.id,
          to: blocker.tile,
          outcome: "Blocked"
        }
      }
      return {
        ...base,
        kind: "Shoot",
        on: null,
        to: step.target,
        outcome: "Missed"
      }
    }
    case "Tackle": {
      const victim = pieceById(before, step.on)!
      const dodged = findEvent(events, "Dodged") !== undefined
      const tackled = findEvent(events, "Tackled")
      return {
        ...base,
        kind: "Tackle",
        on: victim.id,
        to: victim.tile,
        outcome: dodged ? "Dodged" : tackled?.stole ? "Stole" : "KnockedDown"
      }
    }
    case "Rally":
      return {
        ...base,
        kind: "Rally",
        on: null,
        to: actor.tile,
        outcome: "Done"
      }
    default:
      return null
  }
}

/** Moves everything the screen shows along with a step that has been played. */
export const follow = (
  model: GameModel,
  step: Step,
  { events, match, rolled }: Played & { readonly rolled: boolean },
  manager?: ManagerId
): GameModel => {
  const before = model.match
  let id = model.log[0]?.id ?? 0
  const said: Array<LogEntry> = events.flatMap((event): ReadonlyArray<LogEntry> => {
    const line = describe(match, event)
    return line === null
      ? []
      : [{ ...line, id: ++id, minute: before.minute, side: before.side }]
  })
  const moment = manager === undefined
    ? null
    : reactionFor(match, events)
  if (manager !== undefined && moment !== null) {
    said.push({
      id: ++id,
      minute: before.minute,
      side: "Ebony",
      text: lineFor(manager, moment),
      tone: "rival"
    })
  }
  const sameTurn = match.turn === before.turn && match.status === before.status

  // After a pass the receiver is usually next. Otherwise stay on this piece
  // for as long as it has something left to do.
  const actor = "id" in step ? pieceById(match, step.id) : undefined
  const holder = match.pieces.find((piece) => holdsBall(match, piece))
  const next = !sameTurn || actor === undefined
    ? undefined
    : [step._tag === "Pass" ? holder : undefined, actor].find((piece) =>
      piece !== undefined && piece.side === match.side && hasOrders(match, piece)
    )

  return {
    ...model,
    match,
    book: record(model.book, match, events),
    selected: next?.id ?? null,
    inspected: null,
    dragging: null,
    aim: "Run",
    past: sameTurn && !rolled
      ? [...model.past, { match: before, book: model.book }]
      : [],
    log: [...said.toReversed(), ...model.log].slice(0, LOG_LENGTH),
    headline: said.findLast(({ tone }) => tone !== "plain" && tone !== "rival") ??
      (events.some(({ _tag }) => _tag === "StartedTurn") ? model.headline : null),
    action: actionOf(
      before,
      match,
      step,
      events,
      (model.action?.id ?? 0) + 1,
      model.dragging
    ),
    substituting: sameTurn && step._tag !== "Swap"
      ? model.substituting
      : false,
    substituteFirst: sameTurn && step._tag !== "Swap"
      ? model.substituteFirst
      : null
  }
}

/** Plays a step with the match's own dice. The events are for the sounds. */
export const advance = (
  model: GameModel,
  step: Step,
  manager?: ManagerId
): {
  readonly model: GameModel
  readonly events: ReadonlyArray<MatchEvent>
} => {
  const played = playSeeded(model.match, step)
  return { model: follow(model, step, played, manager), events: played.events }
}

/** Moves on from a penalty that is being watched. */
export const settleKick = (model: GameModel, manager?: ManagerId): GameModel =>
  model.kick === null
    ? model
    : {
      ...follow(model, model.kick.step, model.kick.played, manager),
      kick: null
    }

export const undo = (model: GameModel): GameModel => {
  const before = model.past.at(-1)
  return before === undefined ? model : {
    ...model,
    ...before,
    past: model.past.slice(0, -1),
    selected: null,
    inspected: null,
    dragging: null,
    aim: "Run",
    headline: null,
    action: null,
    substituting: false,
    substituteFirst: null
  }
}

/** How long the rival waits, so that a roll or a movement animation can be read. */
export const rivalPause = (model: GameModel): number => {
  if (model.headline !== null) return 1300
  const action = model.action
  if (action === null) return 420
  if (
    action.kind === "Move" &&
    (action.route !== "Run" || action.traits.length > 0)
  ) return 820
  if (action.kind === "Rally") return 760
  return 420
}

