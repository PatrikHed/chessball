import type { MatchEvent, Step } from "../domain/Rules.ts"
import type { Seat, ServerMessage } from "../online/Protocol.ts"
import type { GameModel, Online } from "./GameDef.ts"
import { follow, settleKick, startGame } from "./state.ts"

/** The board before the room has been heard from. */
export const startOnline = ({ code, pace, side }: Seat): GameModel => ({
  ...startGame({ seed: 0, pace }),
  online: {
    side,
    code,
    connected: false,
    refused: null,
    status: null,
    pending: null,
    deadline: null,
    awayUntil: null,
    now: 0,
    leaving: false,
    copied: false
  }
})

export interface Heard {
  readonly model: GameModel
  /** An order to hear, when the update brought one that wasn't foreseen. */
  readonly shown: {
    readonly step: Step
    readonly events: ReadonlyArray<MatchEvent>
  } | null
  /** Whether a new match kicked off. */
  readonly kickedOff: boolean
}

/** Puts a board up as it is, with nothing to watch on the way there. */
const place = (model: GameModel, match: GameModel["match"]): GameModel => ({
  ...model,
  match,
  selected: null,
  inspected: null,
  dragging: null,
  aim: "Run",
  past: [],
  headline: null,
  action: null,
  kick: null
})

/** Takes in what the room says. Its board always wins over the one on screen. */
export const hear = (
  before: GameModel,
  online: Online,
  update: ServerMessage,
  at: number
): Heard => {
  const { match, played, status } = update
  const known = online.status
  const sameBoard = known !== null && status.seq === known.seq
  const next: Online = {
    ...online,
    connected: true,
    status,
    pending: sameBoard && !update.refused && online.connected
      ? online.pending
      : null,
    deadline: update.turnLeft === null ? null : at + update.turnLeft,
    awayUntil: update.awayLeft === null ? null : at + update.awayLeft,
    now: at,
    leaving: online.leaving && status.phase !== "Over"
  }
  const foreseen = online.pending?.foreseen === true
  const model = { ...before, online: next }
  const silent = (model: GameModel): Heard => ({
    model,
    shown: null,
    kickedOff: false
  })

  if (known === null || status.round !== known.round) {
    return {
      model: {
        ...startGame({ seed: 0, pace: match.pace }),
        match,
        showRules: before.showRules,
        online: next
      },
      shown: null,
      kickedOff: known !== null
    }
  }
  if (!online.connected) return silent(place(model, match))
  if (sameBoard) {
    return silent(update.refused && foreseen ? place(model, match) : model)
  }
  if (played === null || status.seq !== known.seq + 1) {
    return silent(place(model, match))
  }
  if (foreseen) {
    return silent(
      played.by === online.side ? { ...model, match } : place(model, match)
    )
  }
  const { events, rolled, step } = played
  const settled = settleKick(model)
  const result = match.penalties.kicks.at(-1)
  return {
    model: step._tag === "Penalty" && result !== undefined
      ? { ...settled, kick: { step, result, played: { match, events, rolled } } }
      : follow(settled, step, { match, events, rolled }),
    shown: { step, events },
    kickedOff: false
  }
}
