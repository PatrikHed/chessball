import { managerOf } from "../../domain/Managers.ts"
import { GameDef, GameMessage, type GameModel } from "../GameDef.ts"
import { hasAbility } from "../../domain/Piece.ts"
import {
  canClear,
  canPlay,
  canRally,
  canRun,
  holdsBall,
  isCheck
} from "../../domain/Rules.ts"
import { isLive, isRivalTurn, readyPieces, selectedPiece, targetAt } from "../state.ts"
import { momentumOf } from "../momentum.ts"
import { effectiveAim } from "../targets.ts"
import { turnClock } from "./Online.ts"
import { Glyph } from "./Icons.ts"
import { titles } from "./Panel.ts"

export const scoreboard = GameDef.fragment((h, model: GameModel) => {
  const { half, minute, score, side, penalties, status } = model.match
  const career = h.props.career
  const kicksTaken = penalties.kicks.length > 0
  const team = (name: "Ivory" | "Ebony") =>
    h.div.class("team", `team-${name.toLowerCase()}`, side === name && "is-up")
      .children(
        h.span.class("team-name").children(
          name,
          model.online?.side === name &&
            h.span.class("team-you").children("You")
        ),
        h.span.class("team-score").children(String(score[name])),
        kicksTaken &&
          h.span.class("team-pens").children(
            `(${penalties.score[name]})`
          )
      )
  const phase = status._tag === "Penalties"
    ? "Penalties"
    : status._tag === "FullTime" && kicksTaken
    ? `Pens ${penalties.score.Ivory}–${penalties.score.Ebony}`
    : half === 1
    ? "1st half"
    : "2nd half"
  const crowd = h.props.broadcast === true
    ? momentumOf(model.match, model.book)
    : null
  return h.header.class("scoreboard").children(
    h.button.attr("type", "button").class("brand")
      .on("click", GameMessage.ClickedLeave()).children("Chess Ball"),
    h.div.class("scoreline-wrap").children(
      h.div.class("scoreline").children(
        team("Ivory"),
        h.div.class("clock").children(
          h.span.class("clock-minute").children(`${minute}′`),
          h.span(phase),
          turnClock(h, model),
          career !== undefined &&
            h.span.class("clock-round").children(
              `Round ${career.round + 1}/${career.rounds}${
                h.props.manager === undefined
                  ? ""
                  : ` · vs ${managerOf(h.props.manager).shortName}`
              }`
            )
        ),
        team("Ebony")
      ),
      crowd !== null && h.div.class("momentum").attrs({
        title: "The crowd swings with goals, saves, tackles, interceptions, passes and shots on goal."
      }).children(
        h.div.class("momentum-track").attrs({
          role: "img",
          "aria-label":
            `Crowd momentum: Ivory ${crowd.ivory}%, Ebony ${100 - crowd.ivory}%`
        }).style({ "--share": String(crowd.ivory) }).children(
          h.span.class("momentum-fill"),
          h.span.class("momentum-marker")
        ),
        h.p.class("momentum-caption").children(
          h.span("Crowd momentum"),
          h.span.class("momentum-lead").children(
            crowd.leader === null ? "Even" : `${crowd.leader} on top`
          )
        )
      )
    ),
    h.div.class("scoreboard-buttons").children(
      h.button.attrs({
        type: "button",
        "aria-label": h.props.muted ? "Turn sound on" : "Turn sound off",
        title: h.props.muted ? "Turn sound on (M)" : "Turn sound off (M)"
      }).class("button button-quiet sound-button")
        .on("click", GameMessage.ToggledSound())
        .children(Glyph(h, h.props.muted ? "soundOff" : "soundOn")),
      h.button.attr("type", "button").class("button button-quiet")
        .on("click", GameMessage.OpenedRules()).children("How to play")
    )
  )
})

const prompt = (model: GameModel, rival: boolean): string => {
  const { match } = model
  const piece = selectedPiece(model)
  if (match.status._tag !== "Playing") return ""
  if (model.online !== null && !isLive(model)) return ""
  if (rival) return `${match.side} are thinking`
  if (model.substituting) {
    return model.substituteFirst === null
      ? "Substitute: choose the first piece"
      : "Substitute: choose the second piece"
  }
  if (match.orders === 0) return "No orders left"
  if (readyPieces(model).length === 0) return "Nobody left to move"
  if (isCheck(match) && piece === undefined) return "Check! Their carrier has a line to goal"
  if (piece === undefined) return `${match.side} to play`
  if (holdsBall(match, piece)) {
    return canClear(match, piece) && hasAbility(piece, "LongPasser")
      ? "Choose a square near the halfway line for the long pass"
      : `${piece.name} is on the ball`
  }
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
  const totalOrders = match.orderLimits[match.side]
  const captain = match.pieces.find((other) =>
    other.side === match.side && hasAbility(other, "Captain")
  )
  const canSubstitute = match.substitutionsLeft[match.side] > 0
  const clearPiece = piece !== undefined && canClear(match, piece) &&
      !hasAbility(piece, "LongPasser")
    ? piece
    : undefined

  const aimButton = (value: "Run" | "Pass", label: string) =>
    h.button.attrs({ type: "button", "aria-pressed": aim === value ? "true" : "false" })
      .disabled(!choosesAim)
      .on("click", GameMessage.PickedAim({ aim: value })).children(label)

  return h.div.class("controls").children(
    h.div.class("orders").attrs({
      role: "img",
      "aria-label": `${match.orders} of ${totalOrders} orders left`
    }).children(
      Array.from({ length: totalOrders }, (_, index) =>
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
    clearPiece !== undefined
      ? h.button.attrs({
        type: "button",
        title: "Clear the ball towards the halfway line"
      }).class("button button-quiet")
        .on("click", GameMessage.RequestedClear({ id: clearPiece.id }))
        .children("Clear")
      : null,
    canSubstitute || model.substituting
      ? h.button.attrs({
        type: "button",
        "aria-pressed": model.substituting ? "true" : "false",
        title: "Swap two of your pieces once a match"
      }).class("button button-quiet")
        .disabled(rival || !playing || (!canSubstitute && !model.substituting))
        .on("click", GameMessage.RequestedSubstitute()).children(
          model.substituting ? "Cancel swap" : "Substitute"
        )
      : null,
    captain !== undefined
      ? h.button.attrs({
        type: "button",
        title: "For one order, pieces within two squares can run again and the orders their runs cost come back"
      }).class("button button-quiet")
        .disabled(rival || !playing || !canRally(match, captain))
        .on("click", GameMessage.RequestedRally({ id: captain.id }))
        .children("Rally")
      : null,
    h.button.attrs({ type: "button", title: "Take back (U)" })
      .class("button button-quiet")
      .disabled(
        rival ||
          (model.online === null
            ? model.past.length === 0
            : model.online.status?.canUndo !== true)
      )
      .on("click", GameMessage.RequestedUndo()).children("Undo"),
    h.button.attrs({ type: "button", title: "End turn (E)" })
      .class("button button-primary", done && "is-due")
      .disabled(rival || !playing)
      .on("click", GameMessage.RequestedEndTurn()).children("End turn")
  )
})
