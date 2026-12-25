import type { Html } from "@effect/ui/html"
import {
  GOAL_ROWS,
  HEIGHT,
  type Tile,
  WIDTH
} from "../../domain/Board.ts"
import type { Match } from "../../domain/Match.ts"
import { otherKindsOf, profiles } from "../../domain/Piece.ts"
import { pieceById } from "../../domain/Rules.ts"
import {
  type GameAction,
  GameDef,
  GameMessage,
  type GameModel
} from "../GameDef.ts"
import { Figure } from "./Token.ts"

const COLS = WIDTH + 2
const CONFETTI = 32

const at = ({ x, y }: Tile) => ({
  left: `${((x + 1.5) / COLS) * 100}%`,
  top: `${((y + 0.5) / HEIGHT) * 100}%`
})

const boardTiles = <M>(h: Html.H<M>) =>
  Array.from({ length: COLS * HEIGHT }, (_, index) => {
    const col = index % COLS
    const row = Math.floor(index / COLS)
    const goal = (col === 0 || col === COLS - 1) &&
      GOAL_ROWS.includes(row)
    const mouth = col === 0 || col === COLS - 1
    if (mouth && !goal) return null
    return h.rect.key(`tile-${col}-${row}`).attrs({
      x: String(col),
      y: String(row),
      width: "1",
      height: "1",
      class: goal
        ? "replay-goal"
        : (col + row) % 2 === 0
        ? "replay-dark"
        : "replay-light"
    })
  })

const replayBoard = <M>(
  h: Html.H<M>,
  match: Match,
  action: GameAction | null
) => {
  const from = action?.from ?? { x: 7, y: 5 }
  const to = action?.to ?? { x: 15, y: 5 }
  const startX = from.x + 1.5
  const startY = from.y + 0.5
  const dx = to.x - from.x
  const dy = to.y - from.y
  const shot = action !== null
  return h.div.class("replay-board").children(
    h.svg.class("replay-svg").attrs({
      viewBox: `0 0 ${COLS} ${HEIGHT}`,
      "aria-hidden": "true"
    }).children(
      ...boardTiles(h),
      h.line.attrs({
        class: "replay-mark",
        x1: String(COLS / 2),
        y1: "0",
        x2: String(COLS / 2),
        y2: String(HEIGHT)
      }),
      h.circle.attrs({
        class: "replay-mark",
        cx: String(COLS / 2),
        cy: String(HEIGHT / 2),
        r: "1.5"
      }),
      shot && h.line.attrs({
        class: "replay-trail",
        x1: String(startX),
        y1: String(startY),
        x2: String(startX + dx),
        y2: String(startY + dy),
        pathLength: "1"
      }),
      h.circle.attrs({
        class: "replay-ball",
        cx: String(startX),
        cy: String(startY),
        r: "0.3"
      }).style({ "--dx": String(dx), "--dy": String(dy) })
    ),
    h.div.class("replay-pieces").attr("aria-hidden", "true").children(
      match.pieces.map((piece) =>
        h.div.key(piece.id).class(
          "replay-piece",
          `piece-${piece.side.toLowerCase()}`,
          action?.by === piece.id && "is-shooter",
          action !== null && action.by !== piece.id &&
            piece.side !== action.side && piece.kind === "King" &&
            "is-keeper"
        ).style(at(piece.tile)).children(
          Figure(h, piece.kind, piece.side, otherKindsOf(piece))
        )
      )
    ),
    h.span.class("replay-bug").attr("aria-hidden", "true").children("Replay")
  )
}

const confetti = <M>(h: Html.H<M>) =>
  h.div.class("confetti").attr("aria-hidden", "true").children(
    Array.from({ length: CONFETTI }, (_, index) =>
      h.span.key(`bit-${index}`).class(
        "confetti-bit",
        `confetti-bit-${index % 4}`
      ).style({
        "--x": `${(index * 37) % 100}%`,
        "--delay": `${(index % 11) * 130}ms`,
        "--drift": `${((index * 13) % 15) - 7}rem`,
        "--spin": `${(index % 2 === 0 ? 1 : -1) * (340 + (index * 53) % 400)}deg`,
        "--fall": `${110 + (index * 7) % 22}%`
      })
    )
  )

export const goalShow = GameDef.fragment((h, model: GameModel) => {
  const { match } = model
  if (match.status._tag !== "Scored") return null
  const { by, side } = match.status
  const scorer = pieceById(match, by)
  const minute = model.log[0]?.minute ?? match.minute
  const action = model.action !== null && model.action.kind === "Shoot"
    ? model.action
    : null
  return h.div.class(
    "break",
    "goal-show",
    `goal-show-${side.toLowerCase()}`
  ).attrs({ role: "status" }).children(
    confetti(h),
    h.div.class("goal-card").children(
      h.div.class("goal-copy").children(
        h.p.class("goal-kicker").children(`Goal! · ${minute}′`),
        h.p.class("goal-title").children("GOAL!"),
        scorer !== undefined && h.div.class("goal-scorer").children(
          h.span.class(
            "goal-figure",
            `piece-${scorer.side.toLowerCase()}`
          ).children(
            Figure(h, scorer.kind, scorer.side, otherKindsOf(scorer))
          ),
          h.span.class("goal-who").children(
            h.span.class("goal-name").children(scorer.name),
            h.span.class("goal-role").children(
              `${side} · ${profiles[scorer.kind].role}`
            )
          )
        ),
        h.p.class("goal-scoreline").children(
          h.span.class("goal-team", "goal-team-ivory").children("Ivory"),
          h.span.class("goal-score").children(
            `${match.score.Ivory} – ${match.score.Ebony}`
          ),
          h.span.class("goal-team", "goal-team-ebony").children("Ebony")
        ),
        h.div.class("break-actions").children(
          h.button.attr("type", "button").class("button button-primary")
            .on("click", GameMessage.RequestedRestart()).children("Kick off")
        )
      ),
      action !== null && h.div.class("goal-replay").children(
        replayBoard(h, match, action)
      )
    )
  )
})
