import type { Html } from "@effect/ui/html"
import {
  GOAL_ROWS,
  HEIGHT,
  indexOf,
  opponent,
  sameTile,
  type Tile,
  tileName,
  tiles,
  WIDTH
} from "../../domain/Board.ts"
import type { Match } from "../../domain/Match.ts"
import {
  ballTile,
  carrierOf,
  dangerOf,
  isCheck,
  isDown,
  pieceById
} from "../../domain/Rules.ts"
import {
  type Direction,
  GameDef,
  type GameAction,
  GameMessage,
  type GameModel,
  type LogEntry,
  PitchRef
} from "../GameDef.ts"
import { otherKindsOf, type Piece } from "../../domain/Piece.ts"
import {
  inspectedPiece,
  isRivalTurn,
  pieceAt,
  readyPieces,
  selectedPiece,
  targetAt,
  viewer
} from "../state.ts"
import { TrackDrag } from "../drag.ts"
import { type Target, targetsFor, tileKey } from "../targets.ts"
import { matchBreak } from "./Break.ts"
import { connectionNotice } from "./Online.ts"
import { rivalBriefing } from "./Rivalry.ts"
import { actionEffects, routeSlug } from "./Effects.ts"
import { Figure } from "./Token.ts"

const at = ({ x, y }: Tile) => ({ "--x": String(x), "--y": String(y) })

const sign = (value: number): number => value === 0 ? 0 : value > 0 ? 1 : -1

const direction = (dx: number, dy: number) => ({
  "--dir-x": String(sign(dx)),
  "--dir-y": String(sign(dy))
})

const stagedRoute = (action: GameAction | null): GameAction["route"] | null =>
  action !== null && action.kind === "Move" && !action.dragged &&
    action.route !== "Run" && action.via !== null
    ? action.route
    : null

const stagedVars = (action: GameAction): Record<string, string> =>
  action.via === null ? {} : {
    "--start-dx": String(action.from.x - action.to.x),
    "--start-dy": String(action.from.y - action.to.y),
    "--via-dx": String(action.via.x - action.to.x),
    "--via-dy": String(action.via.y - action.to.y)
  }

interface Motion {
  readonly className: string
  readonly vars: Record<string, string>
}

const motionFor = (action: GameAction | null, piece: Piece): Motion | null => {
  if (action === null) return null
  if (action.jumped === piece.id) {
    return { className: "motion-jumped", vars: {} }
  }
  const toward = direction(
    action.to.x - action.from.x,
    action.to.y - action.from.y
  )
  if (action.by === piece.id) {
    switch (action.kind) {
      case "Move": {
        if (action.dragged) return null
        if (action.route !== "Run" && action.via !== null) {
          return {
            className: `motion-${routeSlug(action.route)}`,
            vars: stagedVars(action)
          }
        }
        if (action.traits.includes("ExtraAction")) {
          return { className: "motion-extra", vars: toward }
        }
        if (action.traits.includes("Extended")) {
          return { className: "motion-dash", vars: toward }
        }
        return { className: "motion-move", vars: {} }
      }
      case "Pass":
        return { className: "motion-pass", vars: toward }
      case "Clear":
        return { className: "motion-clear", vars: toward }
      case "Shoot":
        return { className: "motion-shoot", vars: toward }
      case "Tackle":
        return { className: "motion-tackle", vars: toward }
      case "Swap":
        return { className: "motion-swap", vars: {} }
      case "Rally":
        return { className: "motion-rally", vars: {} }
    }
  }
  if (action.on === piece.id) {
    if (action.kind === "Tackle") {
      if (action.outcome === "Dodged") {
        const dx = action.to.x - action.from.x
        const dy = action.to.y - action.from.y
        return { className: "motion-dodge", vars: direction(-dy, dx) }
      }
      return { className: "motion-tackled", vars: {} }
    }
    if (action.kind === "Swap") return { className: "motion-swap", vars: {} }
    if (
      (action.kind === "Pass" || action.kind === "Clear" ||
        action.kind === "Shoot") &&
      (action.outcome === "Passed" || action.outcome === "Intercepted" ||
        action.outcome === "Saved" || action.outcome === "Blocked")
    ) {
      return {
        className: "motion-catch",
        vars: {
          "--catch-delay": action.kind === "Shoot" ? "300ms" : "230ms"
        }
      }
    }
  }
  return null
}

const goalTiles: ReadonlyArray<Tile> = [-1, WIDTH].flatMap((x) =>
  GOAL_ROWS.map((y) => ({ x, y }))
)

const lowerThird = <M>(h: Html.H<M>, match: Match, entry: LogEntry) => {
  const piece = entry.piece === undefined
    ? undefined
    : pieceById(match, entry.piece)
  return h.div.key(`headline-${entry.id}`).class(
    "lower-third",
    `lower-third-${entry.side.toLowerCase()}`,
    `lower-third-${entry.tone}`
  ).attr("aria-hidden", "true").children(
    h.span.class(
      "lower-third-figure",
      piece === undefined
        ? "lower-third-ball"
        : `piece-${piece.side.toLowerCase()}`
    ).children(
      piece === undefined
        ? null
        : Figure(h, piece.kind, piece.side, otherKindsOf(piece))
    ),
    h.div.class("lower-third-copy").children(
      h.span.class("lower-third-kicker").children(
        `${entry.kicker ?? entry.side} · ${entry.minute}′`
      ),
      h.span.class("lower-third-line").children(entry.text)
    )
  )
}

const actionName: Record<Target["kind"], string> = {
  run: "Run here",
  pass: "Pass",
  shoot: "Shoot",
  tackle: "Tackle",
  clear: "Long pass"
}

/** Reads the cursor's square aloud, for play with a keyboard and a screen reader. */
const describeCursor = (model: GameModel): string => {
  const { cursor } = model
  if (cursor === null) return ""
  const piece = pieceAt(model, cursor)
  const target = targetAt(model, cursor)
  return [
    cursor.x < 0 || cursor.x >= WIDTH ? "Goal" : tileName(cursor),
    piece && `${piece.name}, ${piece.side} ${piece.kind}`,
    piece && carrierOf(model.match)?.id === piece.id && "has the ball",
    target && `${actionName[target.kind]}, ${target.chance}%`
  ].filter(Boolean).join(". ")
}

/** Lines on the grass, in squares. The left goal's column comes before the board. */
const markings = GameDef.fragment((h) => {
  const left = 1
  const right = WIDTH + 1
  const middle = (left + right) / 2
  const centre = HEIGHT / 2
  const goalTop = GOAL_ROWS[0]!
  const goalBottom = goalTop + GOAL_ROWS.length
  const top = goalTop - 1
  const depth = goalBottom + 1 - top
  const half = GOAL_ROWS.length / 2

  /** One end of the pitch. `out` points from the board towards the goal. */
  const end = (line: number, out: 1 | -1) => {
    const edge = line - out * 2
    const meshX = [0.25, 0.5].map((x) => `M${line + out * x} ${goalTop}v${2 * half}`)
    const meshY = Array.from({ length: 4 * half - 1 }, (_, row) =>
      `M${line} ${goalTop + (row + 1) / 2}h${out * 0.7}`)
    return [
      h.path.attr("d", `M${line - out * 0.06} ${top}H${edge}v${depth}H${line - out * 0.06}`),
      h.path.attr(
        "d",
        `M${edge} ${centre - 0.8}a1 1 0 0 ${out === 1 ? 0 : 1} 0 1.6`
      ),
      h.path.attrs({
        class: "net",
        d: `M${line} ${goalTop}h${out * 0.7}V${goalBottom}H${line}`
      }),
      h.path.attrs({ class: "mesh", d: [...meshX, ...meshY].join("") })
    ]
  }

  return h.svg.class("markings").attrs({
    viewBox: `0 0 ${WIDTH + 2} ${HEIGHT}`,
    "aria-hidden": "true"
  }).children(
    h.rect.attrs({
      x: `${left + 0.06}`,
      y: "0.06",
      width: `${WIDTH - 0.12}`,
      height: `${HEIGHT - 0.12}`
    }),
    h.path.attr("d", `M${middle} 0.06V${HEIGHT - 0.06}`),
    h.circle.attrs({ cx: `${middle}`, cy: `${centre}`, r: "1.5" }),
    h.circle.attrs({ class: "spot", cx: `${middle}`, cy: `${centre}`, r: "0.07" }),
    end(left, -1),
    end(right, 1)
  )
})

const arrows: Record<string, Direction> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right"
}

export const pitch = GameDef.fragment((h, model: GameModel) => {
  const { action, cursor, dragging, match } = model
  const rival = isRivalTurn(model, h.props.opponent)
  const me = viewer(model, h.props.opponent)
  const selected = rival ? undefined : selectedPiece(model)
  const targets = selected === undefined
    ? new Map<string, Target>()
    : targetsFor(match, selected, model.aim)
  const inspected = inspectedPiece(model)
  const danger = inspected !== undefined &&
      inspected.side === opponent(me)
    ? dangerOf(match, inspected)
    : undefined
  const readyList = rival ? [] : readyPieces(model)
  const ready = new Set(readyList.map(({ id }) => id))
  const draggable = new Set(
    model.substituting || match.status._tag !== "Playing"
      ? []
      : readyList.map(({ tile }) => tileKey(tile))
  )
  const carrier = carrierOf(match)
  const check = isCheck(match)
  const staged = stagedRoute(action)
  const ballStaged = staged !== null && action !== null && action.kind === "Move" &&
    action.carried
  const broadcast = h.props.broadcast === true
  const shooting = broadcast && action !== null && action.kind === "Shoot"
  const goalShake = shooting && action.outcome === "Scored"

  const square = (tile: Tile, goal: boolean) => {
    const target = targets.get(tileKey(tile))
    const onTile = cursor !== null && sameTile(cursor, tile)
    return h.div.key(`tile-${tileKey(tile)}`).class(
      "tile",
      goal ? "tile-goal" : (tile.x + tile.y) % 2 === 0 ? "tile-dark" : "tile-light",
      !goal && danger?.has(indexOf(tile)) && "in-danger",
      draggable.has(tileKey(tile)) && "is-draggable",
      target && `can-${target.kind}`,
      onTile && "at-cursor"
    ).style(at(tile))
      .on("pointerenter", ({ pointerType }) =>
        pointerType === "touch" && dragging === null
          ? undefined
          : GameMessage.HoveredTile({ tile }))
      .on("pointerdown", ({ button }) =>
        button === 0 ? GameMessage.PressedTile({ tile }) : undefined)
      .on("pointerup", GameMessage.ReleasedOnTile({ tile }))
      .on("click", GameMessage.ClickedTile({ tile }))
  }

  return h.div.class("pitch-frame").children(
    h.div.ref(PitchRef).class(
      "pitch",
      rival && "is-waiting",
      dragging !== null && "is-holding",
      goalShake && "is-goal-shake"
    ).onMount(TrackDrag()).style({
      "--width": String(WIDTH),
      "--height": String(HEIGHT)
    }).attrs({
      tabindex: "0",
      role: "application",
      "aria-label":
        "Pitch. Arrow keys move the cursor, Enter chooses, N finds your next piece."
    })
      // Lifting a finger leaves the pitch too, just before its click. Clearing the
      // cursor then would make every tap on a risky square a first tap.
      .on("pointerleave", ({ pointerType }) =>
        pointerType === "touch" ? undefined : GameMessage.LeftPitch())
      .on("keydown", ({ key }) => {
        if (model.intro) {
          return key === "Enter" || key === " "
            ? GameMessage.StartedMatch()
            : undefined
        }
        const direction = arrows[key]
        return direction !== undefined
          ? GameMessage.PressedArrow({ direction })
          // Between spells of play, Enter belongs to the buttons over the pitch.
          : (key === "Enter" || key === " ") && cursor !== null &&
              match.status._tag === "Playing"
          ? GameMessage.ClickedTile({ tile: cursor })
          : undefined
      }, { preventDefault: true })
      .children(
        h.div.class("tiles").children(
          tiles.map((tile) => square(tile, false)),
          goalTiles.map((tile) => square(tile, true))
        ),
        markings(h),
        h.div.class("pieces").children(
          match.pieces.map((piece) => {
            const motion = motionFor(action, piece)
            const stagedPiece = staged !== null && action !== null &&
              action.by === piece.id
            return h.div.key(piece.id).class(
              "piece",
              `piece-${piece.side.toLowerCase()}`,
              piece.id === model.selected && !rival && "is-selected",
              piece.id === model.inspected && "is-inspected",
              piece.id === dragging && "is-dragging",
              piece.id === model.substituteFirst && !rival && "is-selected",
              isDown(match, piece) && "is-down",
              piece.side === match.side && !rival && !ready.has(piece.id) &&
                match.status._tag === "Playing" && "is-spent",
              check && piece.kind === "King" && piece.side === match.side &&
                "in-check",
              stagedPiece && "is-staged",
              stagedPiece && staged !== null && `stage-${routeSlug(staged)}`
            ).style({ ...at(piece.tile), ...(motion?.vars ?? {}) }).children(
              motion === null || action === null
                ? Figure(h, piece.kind, piece.side, otherKindsOf(piece))
                : h.div.key(`motion-${action.id}`).class(
                  "piece-motion",
                  motion.className
                ).children(
                  Figure(h, piece.kind, piece.side, otherKindsOf(piece))
                )
            )
          }),
          h.div.key("ball").class(
            "ball",
            carrier !== undefined && "is-held",
            carrier !== undefined && carrier.id === dragging && "is-dragging",
            action !== null &&
              (action.kind === "Pass" || action.kind === "Clear" ||
                action.kind === "Shoot") && "is-flying",
            action !== null && action.kind === "Shoot" && "is-flying-shoot",
            ballStaged && "is-staged",
            ballStaged && staged !== null && `stage-${routeSlug(staged)}`
          ).style({
            ...at(ballTile(match)),
            ...(ballStaged && action !== null ? stagedVars(action) : {})
          }).children(
            h.span.key(
              action !== null &&
                (action.kind === "Pass" || action.kind === "Clear" ||
                  action.kind === "Shoot" || ballStaged)
                ? `ball-skin-${action.id}`
                : "ball-skin"
            ).class("ball-skin")
          )
        ),
        actionEffects(h, model),
        shooting && action !== null && h.div.key(`shot-drama-${action.id}`)
          .class(
            "shot-drama",
            `shot-drama-${action.side.toLowerCase()}`,
            `shot-drama-${action.outcome.toLowerCase()}`
          ).attr("aria-hidden", "true"),
        // Certain things need no number. The rest show it before you commit.
        h.div.class("odds-layer").children(
          [...targets.values()].filter(({ chance }) => chance < 100).map(
            ({ chance, tile }) =>
              h.div.key(`odds-${tileKey(tile)}`).class("odds").style(at(tile))
                .children(h.span(`${chance}%`))
          )
        ),
        model.headline !== null && match.status._tag === "Playing" &&
          (broadcast
            ? lowerThird(h, match, model.headline)
            : h.div.key(`headline-${model.headline.id}`).class(
              "headline",
              `headline-${model.headline.side.toLowerCase()}`
            ).attr("aria-hidden", "true").children(model.headline.text)),
        (model.briefing ? rivalBriefing(h, model) : null) ?? matchBreak(h, model),
        connectionNotice(h, model)
      ),
    h.p.class("visually-hidden").attr("aria-live", "polite").children(
      describeCursor(model)
    )
  )
})
