import { GameDef, GameMessage, type GameModel } from "../GameDef.ts"
import { ORDERS_PER_TURN } from "../../domain/Match.ts"
import { canPlay, canRun, holdsBall, isCheck } from "../../domain/Rules.ts"
import { isRivalTurn, readyPieces, selectedPiece, targetAt } from "../state.ts"
import { effectiveAim } from "../targets.ts"
import { titles } from "./Panel.ts"

export const scoreboard = GameDef.fragment((h, model: GameModel) => {
  const { half, minute, score, side } = model.match
  const team = (name: "Ivory" | "Ebony") =>
    h.div.class("team", `team-${name.toLowerCase()}`, side === name && "is-up")
      .children(
        h.span.class("team-name").children(name),
        h.span.class("team-score").children(String(score[name]))
      )
  return h.header.class("scoreboard").children(
    h.button.attr("type", "button").class("brand")
      .on("click", GameMessage.ClickedLeave()).children("Chess Ball"),
    h.div.class("scoreline").children(
      team("Ivory"),
      h.div.class("clock").children(
        h.span.class("clock-minute").children(`${minute}′`),
        h.span(half === 1 ? "1st half" : "2nd half")
      ),
      team("Ebony")
    ),
    h.button.attr("type", "button").class("button button-quiet rules-button")
      .on("click", GameMessage.OpenedRules()).children("How to play")
  )
})

const prompt = (model: GameModel, rival: boolean): string => {
  const { match } = model
  const piece = selectedPiece(model)
  if (match.status._tag !== "Playing") return ""
  if (rival) return "Ebony are thinking"
  if (match.orders === 0) return "No orders left"
  if (readyPieces(model).length === 0) return "Nobody left to move"
  if (isCheck(match) && piece === undefined) return "Check! Their carrier has a line to goal"
  if (piece === undefined) return `${match.side} to play`
  if (holdsBall(match, piece)) return `${piece.name} is on the ball`
  return canPlay(match, piece) || canRun(match, piece)
    ? `${piece.name} is ready`
    : piece.name
}

export const controls = GameDef.fragment((h, model: GameModel) => {
  const { match } = model
  const rival = isRivalTurn(model, h.props.opponent)
  const piece = rival ? undefined : selectedPiece(model)
  const aim = piece === undefined ? "Run" : effectiveAim(match, piece, model.aim)
  const choosesAim = piece !== undefined && holdsBall(match, piece) &&
    canRun(match, piece) && canPlay(match, piece)
  const playing = match.status._tag === "Playing"
  const target = rival ? undefined : targetAt(model, model.cursor)
  const done = playing && !rival &&
    (match.orders === 0 || readyPieces(model).length === 0)

  const aimButton = (value: "Run" | "Pass", label: string) =>
    h.button.attrs({ type: "button", "aria-pressed": aim === value ? "true" : "false" })
      .disabled(!choosesAim)
      .on("click", GameMessage.PickedAim({ aim: value })).children(label)

  return h.div.class("controls").children(
    h.div.class("orders").attrs({
      role: "img",
      "aria-label": `${match.orders} of ${ORDERS_PER_TURN} orders left`
    }).children(
      Array.from({ length: ORDERS_PER_TURN }, (_, index) =>
        h.span.class(
          "order",
          index < match.orders && `order-${match.side.toLowerCase()}`
        ))
    ),
    h.p.class("prompt", isCheck(match) && !rival && "is-check")
      .attr("aria-live", "polite").children(
        target !== undefined && target.chance < 100
          ? [
            `${titles[target.kind]} at ${target.chance}%`,
            // A tap shows the odds first; a mouse has already hovered.
            h.span.class("tap-hint").children("Tap again to commit")
          ]
          : prompt(model, rival)
      ),
    h.div.class("aim").attrs({ role: "group", "aria-label": "Empty squares" })
      .children(aimButton("Run", "Run"), aimButton("Pass", "Pass into space")),
    h.button.attrs({
      type: "button",
      "aria-pressed": model.showDanger ? "true" : "false",
      title: "Show where they can tackle next turn (D)"
    }).class("button button-quiet").on("click", GameMessage.ToggledDanger())
      .children("Danger"),
    h.button.attrs({ type: "button", title: "Take back (U)" })
      .class("button button-quiet")
      .disabled(rival || model.past.length === 0)
      .on("click", GameMessage.RequestedUndo()).children("Undo"),
    h.button.attrs({ type: "button", title: "End turn (E)" })
      .class("button button-primary", done && "is-due")
      .disabled(rival || !playing)
      .on("click", GameMessage.RequestedEndTurn()).children("End turn")
  )
})
