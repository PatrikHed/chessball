import { opponent, type Side } from "../../domain/Board.ts"
import {
  PENALTY_KICKS,
  PenaltyDirection,
  penaltyKeeperId,
  penaltyShooterId
} from "../../domain/Match.ts"
import { otherKindsOf, type Piece } from "../../domain/Piece.ts"
import { pieceById } from "../../domain/Rules.ts"
import { GameDef, GameMessage, type GameModel } from "../GameDef.ts"
import { isKicking } from "../penalty.ts"
import { Figure } from "./Token.ts"

/* The scene is drawn on a 1000 × 647 canvas, as wide as the pitch, from a camera
   behind the taker. It is drawn past its edges, so a tall phone screen shows more
   sky and grass. styles.css places the pieces and the ball on the same canvas. */

const VANISH_X = 500
const VANISH_Y = 300
/** The width of a square on the goal line, and how far the line is below the horizon. */
const SQUARE = 193
const DROP = 100
/** How many squares the camera stands from the goal line. */
const CAMERA = 5.5
const BAR_Y = 190

const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`

/** How large things look `depth` squares in front of the goal line. */
const scaleAt = (depth: number) => CAMERA / (CAMERA - depth)

/** A spot on the grass, `across` squares right of the middle of the goal. */
const ground = (across: number, depth: number) =>
  point(
    VANISH_X + across * SQUARE * scaleAt(depth),
    VANISH_Y + DROP * scaleAt(depth)
  )

const BACK = -1
const FRONT = 5
const REACH = 12

/** Every other square of the board, as one path. */
const squares = Array.from({ length: FRONT - BACK }, (_, row) => {
  const depth = BACK + row
  return Array.from({ length: REACH }, (_, index) => {
    const left = index * 2 - REACH + 0.5 + (row % 2)
    return `M${ground(left, depth)}L${ground(left + 1, depth)}L${
      ground(left + 1, depth + 1)
    }L${ground(left, depth + 1)}z`
  }).join("")
}).join("")

const lines = [
  `M${ground(-REACH, 0)}L${ground(REACH, 0)}`,
  `M${ground(-2.5, 0)}L${ground(-2.5, 2)}L${ground(2.5, 2)}L${ground(2.5, 0)}`
].join("")

/** The net's back corners stand behind the goal line, so they look closer in. */
const goal = { left: 210, right: 790, top: BAR_Y, bottom: 400 }
const back = { left: 252, right: 748, top: 214, bottom: 385 }

const between = (from: number, to: number, count: number) =>
  Array.from(
    { length: count + 1 },
    (_, index) => from + (to - from) * index / count
  )

const mesh = [
  ...between(back.left, back.right, 22).map((x) =>
    `M${point(x, back.top)}V${back.bottom}`
  ),
  ...between(back.top, back.bottom, 8).map((y) =>
    `M${point(back.left, y)}H${back.right}`
  ),
  // The roof runs back from the bar, and the sides back from each post.
  ...between(0, 1, 22).map((t) =>
    `M${point(goal.left + (goal.right - goal.left) * t, goal.top)}L${
      point(back.left + (back.right - back.left) * t, back.top)
    }`
  ),
  ...[[goal.left, back.left], [goal.right, back.right]].flatMap((
    [post, corner]
  ) => [
    ...between(0, 1, 8).map((t) =>
      `M${point(post!, goal.top + (goal.bottom - goal.top) * t)}L${
        point(corner!, back.top + (back.bottom - back.top) * t)
      }`
    ),
    ...[1 / 3, 2 / 3].map((t) => {
      const x = post! + (corner! - post!) * t
      const top = goal.top + (back.top - goal.top) * t
      const bottom = goal.bottom + (back.bottom - goal.bottom) * t
      return `M${point(x, top)}V${bottom.toFixed(1)}`
    })
  ])
].join("")

/** Rows of Pawns, smaller and dimmer towards the back of the stand. */
const crowd = Array.from({ length: 6 }, (_, row) => {
  const size = 15 + row * 2
  const step = size * 2.3
  const y = 118 + row * 40
  const count = Math.ceil(1500 / step)
  return Array.from({ length: count }, (_, index) => {
    const x = -250 + (index + (row % 2) / 2) * step
    // A fixed scatter, so that the crowd is uneven but never jumps about.
    const sway = ((index * 7 + row * 5) % 5 - 2) * 1.6
    const r = size * 0.5
    return `M${point(x - r, y + sway)}a${r} ${r} 0 1 1 ${size} 0a${r} ${r} 0 1 1 ${-size} 0z` +
      `M${point(x - size, y + 46)}q${size * 0.2} ${-size * 2.1} ${size} ${
        -size * 2.1
      }t${size} ${size * 2.1}z`
  }).join("")
})

const stadium = GameDef.fragment((h) =>
  h.svg.class("penalty-stadium").attrs({
    viewBox: "0 0 1000 647",
    "aria-hidden": "true"
  }).children(
    h.g.attrs({ class: "penalty-crowd" }).children(
      ...crowd.map((d, row) =>
        h.path.attrs({ d, opacity: String(0.35 + row * 0.11) })
      )
    ),
    h.rect.attrs({
      class: "penalty-boards",
      x: "-1000",
      y: "332",
      width: "3000",
      height: "56"
    }),
    h.rect.attrs({
      class: "penalty-grass",
      x: "-1000",
      y: "384.6",
      width: "3000",
      height: "2000"
    }),
    h.path.attrs({ class: "penalty-squares", d: squares }),
    h.path.attrs({ class: "penalty-lines", d: lines }),
    h.ellipse.attrs({
      class: "penalty-spot",
      cx: "500",
      cy: "520",
      rx: "24",
      ry: "8"
    }),
    h.g.attrs({ class: "penalty-net" }).children(
      h.path.attrs({ d: mesh })
    ),
    h.path.attrs({
      class: "penalty-posts",
      d: `M${goal.left} ${goal.bottom}V${goal.top}H${goal.right}V${goal.bottom}`
    })
  )
)

const directionNames: Record<PenaltyDirection, string> = {
  Left: "left",
  Center: "center",
  Right: "right"
}

/** Goalkeeping gloves, which float beside the piece as it has no arms. */
const gloves = GameDef.fragment((h) =>
  (["left", "right"] as const).map((hand) =>
    h.svg.key(hand).class("penalty-glove", `penalty-glove-${hand}`).attrs({
      viewBox: "0 0 40 44",
      "aria-hidden": "true"
    }).children(
      h.path.attrs({
        d: "M9 40V26L3 19q-2-5 3-6l5 5V7q3-4 6 0 3-6 7-1 4-4 6 1 5-1 5 4v18l-4 11z"
      }),
      h.path.attrs({ class: "penalty-cuff", d: "M8 35h24v6H8z" })
    )
  )
)

export const penalties = GameDef.fragment((h, model: GameModel) => {
  const { kick, match, online } = model
  const { penalties, score, side } = match
  const kicking = isKicking(model)
  const friend = h.props.opponent === "Friend"
  const humanShoots = friend || side === (online?.side ?? "Ivory")
  const picked = online?.status?.pick ?? null
  const waiting = kicking || picked !== null
  const shooter = pieceById(match, penaltyShooterId(match, side))
  const keeper = pieceById(match, penaltyKeeperId(match, opponent(side)))
  const shooterName = shooter?.name ?? side
  const keeperName = keeper?.name ?? opponent(side)
  const round = penalties.kicks.length
  const last = penalties.kicks.at(-1)
  const taken = (team: Side) =>
    penalties.kicks.filter((kick) => kick.side === team).length
  const suddenDeath = taken("Ivory") >= PENALTY_KICKS &&
    taken("Ebony") >= PENALTY_KICKS &&
    penalties.score.Ivory === penalties.score.Ebony

  const dots = (team: Side) => {
    const kicks = penalties.kicks.filter((kick) => kick.side === team)
    const count = Math.max(PENALTY_KICKS, kicks.length)
    return h.ol.class("penalty-dots").children(
      Array.from({ length: count }, (_, index) => {
        const kick = kicks[index]
        return h.li.key(`penalty-${team}-${index}`).class(
          "penalty-mark",
          kick === undefined ? "is-pending" : kick.scored ? "is-scored" : "is-saved"
        ).children(kick === undefined ? null : kick.scored ? "●" : "×")
      })
    )
  }

  const outcome = last === undefined || kicking
    ? null
    : last.scored
    ? `Goal! ${pieceById(match, last.shooter)?.name ?? last.shooter} shot ${
      directionNames[last.shot]
    }.`
    : `Saved! ${pieceById(match, last.keeper)?.name ?? last.keeper} guessed ${
      directionNames[last.save]
    }.`

  const instruction = kicking
    ? `${shooterName} shoots.`
    : picked !== null
    ? `You picked ${directionNames[picked]}. Waiting for your opponent.`
    : friend
    ? `${side} to shoot: pick left, center or right.`
    : humanShoots
    ? `${shooterName} steps up. Pick left, center or right.`
    : `${shooterName} shoots for ${side}. Guess where ${keeperName} should dive.`

  const actor = (
    role: "keeper" | "shooter",
    piece: Piece | undefined,
    team: Side
  ) =>
    h.div.key(`${role}-${round}`).class(
      `penalty-${role}`,
      `piece-${team.toLowerCase()}`
    ).children(
      h.div.class("penalty-body").children(
        piece !== undefined &&
          Figure(h, piece.kind, team, otherKindsOf(piece)),
        role === "keeper" && gloves(h)
      )
    )

  return h.div.class("break", "break-penalties").attrs({
    role: "group",
    "aria-label": "Penalties"
  }).children(
    h.div.class(
      "penalty-scene",
      ...(kick === null ? [] : [
        "is-kicking",
        `is-shot-${kick.result.shot.toLowerCase()}`,
        `is-dive-${kick.result.save.toLowerCase()}`,
        kick.result.scored ? "is-goal" : "is-save"
      ])
    ).children(
      stadium(h),
      actor("keeper", keeper, opponent(side)),
      h.div.key(`ball-${round}`).class("penalty-ball").children(
        h.span.class("penalty-ball-skin")
      ),
      actor("shooter", shooter, side),
      h.div.class("penalty-choices").children(
        PenaltyDirection.literals.map((direction) =>
          h.button.key(direction).attrs({
            type: "button",
            // Not `disabled`, which would drop the keyboard's focus every kick.
            "aria-disabled": waiting ? "true" : "false",
            "aria-label": `${humanShoots ? "Shoot" : "Dive"} ${
              directionNames[direction]
            }`
          })
            .class("penalty-choice", picked === direction && "is-picked")
            .on("click", GameMessage.PickedPenaltyDirection({ direction }))
            .children(h.span.class("penalty-target").children(direction))
        )
      ),
      kick !== null &&
        h.p.key("banner").class("penalty-banner").attr("aria-hidden", "true")
          .children(kick.result.scored ? "Goal!" : "Saved!")
    ),
    h.div.class("penalty-hud").children(
      h.p.class("penalty-context").children(
        `Penalties after ${score.Ivory} – ${score.Ebony}${
          suddenDeath ? " · Sudden death" : ""
        }`
      ),
      h.div.class("penalty-scoreline").children(
        h.div.class("penalty-team", "penalty-ivory").children(
          h.span.class("team-name").children("Ivory"),
          dots("Ivory")
        ),
        h.span.class("break-score").children(
          `${penalties.score.Ivory} – ${penalties.score.Ebony}`
        ),
        h.div.class("penalty-team", "penalty-ebony").children(
          h.span.class("team-name").children("Ebony"),
          dots("Ebony")
        )
      ),
      h.p.class("penalty-detail").attr("aria-live", "polite").children(
        outcome !== null && h.span.class("penalty-last").children(outcome, " "),
        instruction
      )
    )
  )
})
