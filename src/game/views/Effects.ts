import type { Html } from "@effect/ui/html"
import { HEIGHT, sameTile, type Tile, WIDTH } from "../../domain/Board.ts"
import { GameDef, type GameAction, type GameModel } from "../GameDef.ts"

const at = ({ x, y }: Tile) => ({ "--x": String(x), "--y": String(y) })

const center = ({ x, y }: Tile) => ({ x: x + 1.5, y: y + 0.5 })

const routeSlugs = {
  Run: "run",
  SideStep: "side-step",
  BackStep: "back-step",
  CheckersJump: "checkers-jump"
} as const satisfies Record<GameAction["route"], string>

/** A route's name in the stylesheet's `motion-`, `stage-` and `fx-` classes. */
export const routeSlug = (route: GameAction["route"]) => routeSlugs[route]

const flightKinds = new Set<GameAction["kind"]>(["Pass", "Clear", "Shoot"])

const heldOutcomes = new Set<GameAction["outcome"]>([
  "Passed",
  "Intercepted",
  "Saved",
  "Blocked"
])

const ring = <M>(h: Html.H<M>, late = false) =>
  h.span.class("fx-ring", late && "fx-ring-late")

const timedStyle = (tile: Tile, ringDelay?: string) => ({
  ...at(tile),
  ...(ringDelay === undefined ? {} : { "--ring-delay": ringDelay })
})

const lineTrail = <M>(
  h: Html.H<M>,
  action: GameAction,
  fromTile: Tile,
  toTile: Tile,
  className: string
) => {
  const from = center(fromTile)
  const to = center(toTile)
  return h.svg.class("fx-lines").attrs({
    viewBox: `0 0 ${WIDTH + 2} ${HEIGHT}`,
    "aria-hidden": "true"
  }).children(
    h.line.key(`trail-${action.id}`).attrs({
      class: `fx-trail ${className}`,
      x1: String(from.x),
      y1: String(from.y),
      x2: String(to.x),
      y2: String(to.y),
      pathLength: "1"
    })
  )
}

const dashTrail = <M>(h: Html.H<M>, action: GameAction) => {
  const from = center(action.from)
  const to = center(action.to)
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy) || 1
  const px = -dy / length
  const py = dx / length
  return h.svg.class("fx-lines").attrs({
    viewBox: `0 0 ${WIDTH + 2} ${HEIGHT}`,
    "aria-hidden": "true"
  }).children(
    [-1, 0, 1].map((offset, index) => {
      const shift = offset * 0.18
      return h.line.key(`dash-${action.id}-${index}`).attrs({
        class: `fx-trail fx-trail-dash fx-dash-${index}`,
        x1: String(from.x + px * shift),
        y1: String(from.y + py * shift),
        x2: String(to.x + px * shift),
        y2: String(to.y + py * shift),
        pathLength: "1"
      })
    })
  )
}

const trail = <M>(h: Html.H<M>, action: GameAction) =>
  lineTrail(
    h,
    action,
    action.from,
    action.to,
    `fx-trail-${action.kind.toLowerCase()} fx-outcome-${action.outcome.toLowerCase()}`
  )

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

const burstAt = <M>(
  h: Html.H<M>,
  tile: Tile,
  key: string,
  className: string,
  flash: boolean,
  ringDelay?: string
) =>
  h.div.key(key).class("fx", "fx-burst", className).style(
    timedStyle(tile, ringDelay)
  ).children(
    ring(h),
    flash && h.span.class("fx-flash")
  )

const burst = <M>(
  h: Html.H<M>,
  action: GameAction,
  key: string,
  className: string,
  flash: boolean
) =>
  burstAt(
    h,
    action.to,
    key,
    `${className} fx-outcome-${action.outcome.toLowerCase()}`,
    flash
  )

const landing = <M>(
  h: Html.H<M>,
  tile: Tile,
  key: string,
  options: {
    readonly className?: string | undefined
    readonly ringDelay?: string | undefined
    readonly double?: boolean | undefined
  } = {}
) =>
  h.div.key(key).class("fx", "fx-landing", options.className).style(
    timedStyle(tile, options.ringDelay)
  ).children(
    ring(h),
    options.double === true && ring(h, true)
  )

const rally = <M>(h: Html.H<M>, action: GameAction) =>
  h.div.key(`rally-${action.id}`).class("fx", "fx-rally").style(
    at(action.from)
  ).children(ring(h), ring(h, true))

const moveEffects = <M>(h: Html.H<M>, action: GameAction) => {
  const route = action.route === "Run" ? null : routeSlug(action.route)
  const via = action.via
  const staged = route !== null && via !== null
  const single = staged && via !== null && sameTile(via, action.to)
  const extra = action.traits.includes("ExtraAction")
  const extended = action.traits.includes("Extended")
  const promoted = action.traits.includes("Promoted")
  const checkers = route === "checkers-jump"

  const finalDelay = staged
    ? checkers
      ? single ? "440ms" : "560ms"
      : single ? "180ms" : "360ms"
    : "0ms"
  const midDelay = checkers ? "440ms" : "150ms"
  const arrivalDelay = checkers
    ? single ? "460ms" : "590ms"
    : staged
    ? single ? "190ms" : "480ms"
    : "300ms"

  return [
    staged && via !== null &&
      lineTrail(h, action, action.from, via, `fx-trail-${route}`),
    extended && dashTrail(h, action),
    checkers && via !== null && burstAt(
      h,
      {
        x: (action.from.x + via.x) / 2,
        y: (action.from.y + via.y) / 2
      },
      `jump-over-${action.id}`,
      "fx-jump-over",
      false,
      "180ms"
    ),
    staged && !single && via !== null && landing(
      h,
      via,
      `landing-mid-${action.id}`,
      {
        className: `fx-landing-mid fx-landing-${route}`,
        ringDelay: midDelay
      }
    ),
    landing(h, action.to, `landing-${action.id}`, {
      className: route === null ? undefined : `fx-landing-${route}`,
      ringDelay: finalDelay,
      double: extra
    }),
    promoted && burstAt(
      h,
      action.to,
      `promote-${action.id}`,
      "fx-promote",
      true,
      arrivalDelay
    )
  ]
}

export const actionEffects = GameDef.fragment((h, { action }: GameModel) => {
  if (action === null) return null
  return h.div.class("fx-layer").attr("aria-hidden", "true").children(
    ...(action.kind === "Move" ? moveEffects(h, action) : []),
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
    action.kind === "Swap" && action.traits.includes("Promoted") && burstAt(
      h,
      action.to,
      `promote-${action.id}`,
      "fx-promote",
      true
    ),
    action.kind === "Rally" && rally(h, action),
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
