import type { Html } from "@effect/ui/html"
import { HEIGHT, type Tile, WIDTH } from "../../domain/Board.ts"
import { GameDef, type GameAction, type GameModel } from "../GameDef.ts"

const at = ({ x, y }: Tile) => ({ "--x": String(x), "--y": String(y) })

const center = ({ x, y }: Tile) => ({ x: x + 1.5, y: y + 0.5 })

const flightKinds = new Set<GameAction["kind"]>(["Pass", "Clear", "Shoot"])

const heldOutcomes = new Set<GameAction["outcome"]>([
  "Passed",
  "Intercepted",
  "Saved",
  "Blocked"
])

const ring = <M>(h: Html.H<M>) => h.span.class("fx-ring")

const trail = <M>(h: Html.H<M>, action: GameAction) => {
  const from = center(action.from)
  const to = center(action.to)
  return h.svg.class("fx-lines").attrs({
    viewBox: `0 0 ${WIDTH + 2} ${HEIGHT}`,
    "aria-hidden": "true"
  }).children(
    h.line.key(`trail-${action.id}`).attrs({
      class: `fx-trail fx-trail-${action.kind.toLowerCase()} fx-outcome-${action.outcome.toLowerCase()}`,
      x1: String(from.x),
      y1: String(from.y),
      x2: String(to.x),
      y2: String(to.y),
      pathLength: "1"
    })
  )
}

const flight = <M>(h: Html.H<M>, action: GameAction) => {
  const startLeft = 62
  const endLeft = heldOutcomes.has(action.outcome) ? 62 : 34
  return h.div.key(`flight-${action.id}`).class(
    "fx",
    "fx-flight",
    `fx-flight-${action.kind.toLowerCase()}`,
    `fx-outcome-${action.outcome.toLowerCase()}`
  ).style({
    ...at(action.from),
    "--bx": `${startLeft}%`,
    "--by": `${startLeft}%`,
    "--dx": String(action.to.x - action.from.x),
    "--dy": String(action.to.y - action.from.y),
    "--ox": String((endLeft - startLeft) / 100),
    "--oy": String((endLeft - startLeft) / 100)
  }).children(h.span.class("fx-ball"))
}

const burst = <M>(
  h: Html.H<M>,
  action: GameAction,
  key: string,
  className: string,
  flash: boolean
) =>
  h.div.key(key).class(
    "fx",
    "fx-burst",
    className,
    `fx-outcome-${action.outcome.toLowerCase()}`
  ).style(at(action.to)).children(
    ring(h),
    flash && h.span.class("fx-flash")
  )

const landing = <M>(
  h: Html.H<M>,
  tile: Tile,
  key: string
) =>
  h.div.key(key).class("fx", "fx-landing").style(at(tile)).children(ring(h))

export const actionEffects = GameDef.fragment((h, { action }: GameModel) => {
  if (action === null) return null
  return h.div.class("fx-layer").attr("aria-hidden", "true").children(
    action.kind === "Move" && landing(h, action.to, `landing-${action.id}`),
    action.kind === "Swap" && landing(
      h,
      action.from,
      `landing-from-${action.id}`
    ),
    action.kind === "Swap" && landing(
      h,
      action.to,
      `landing-to-${action.id}`
    ),
    flightKinds.has(action.kind) && trail(h, action),
    flightKinds.has(action.kind) && flight(h, action),
    action.kind === "Tackle" && burst(
      h,
      action,
      `tackle-${action.id}`,
      "fx-tackle",
      action.outcome !== "Dodged"
    ),
    action.kind === "Shoot" &&
      (action.outcome === "Scored" || action.outcome === "Saved" ||
        action.outcome === "Blocked") && burst(
      h,
      action,
      `shot-${action.id}`,
      "fx-shot",
      action.outcome === "Scored"
    )
  )
})
