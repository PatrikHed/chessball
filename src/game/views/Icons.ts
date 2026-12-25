import type { Html } from "@effect/ui/html"
import type { RangeName, Upgrade } from "../../domain/Career.ts"
import type { Ability, Kind, Piece } from "../../domain/Piece.ts"
import { figures } from "./Token.ts"

export type IconName =
  | "pawnPlus"
  | "sideStep"
  | "backStep"
  | "checkersJump"
  | "ballTackle"
  | "offensiveTackle"
  | "extraAction"
  | "dribbler"
  | "garrincha"
  | "cannonShot"
  | "keeperReach"
  | "substitution"
  | "tireless"
  | "captain"
  | "promotionPath"
  | "longPasser"
  | "replace"
  | "merge"
  | "rangeMove"
  | "rangePass"
  | "rangeTackle"
  | "extraOrder"
  | "reroll"
  | "king"
  | "queen"
  | "rook"
  | "bishop"
  | "knight"
  | "pawn"
  | "random"
  | "soundOn"
  | "soundOff"
  | "trophy"

export const abilityIconName = (ability: Ability): IconName => {
  switch (ability) {
    case "SideStep":
      return "sideStep"
    case "BackStep":
      return "backStep"
    case "CheckersJump":
      return "checkersJump"
    case "CarrierTackle":
      return "ballTackle"
    case "OffensiveTackle":
      return "offensiveTackle"
    case "ExtraAction":
      return "extraAction"
    case "Dribbler":
      return "dribbler"
    case "Garrincha":
      return "garrincha"
    case "KeeperReach":
      return "keeperReach"
    case "Tireless":
      return "tireless"
    case "Captain":
      return "captain"
    case "LongPasser":
      return "longPasser"
  }
}

export const rangeIconName = (range: RangeName): IconName => {
  switch (range) {
    case "Move":
      return "rangeMove"
    case "Pass":
      return "rangePass"
    case "Tackle":
      return "rangeTackle"
  }
}

const kindIconName = (kind: Kind | "Random"): IconName => {
  switch (kind) {
    case "King":
      return "king"
    case "Queen":
      return "queen"
    case "Rook":
      return "rook"
    case "Bishop":
      return "bishop"
    case "Knight":
      return "knight"
    case "Pawn":
      return "pawn"
    case "Random":
      return "random"
  }
}

const baseIconName = (upgrade: Upgrade): IconName => {
  switch (upgrade._tag) {
    case "ExtraPawn":
      return "pawnPlus"
    case "Ability":
      return abilityIconName(upgrade.ability)
    case "Replace":
      return "replace"
    case "Merge":
      return "merge"
    case "ExtraRange":
      return rangeIconName(upgrade.range)
    case "ExtraOrder":
      return "extraOrder"
    case "Dribbler":
      return "dribbler"
    case "Garrincha":
      return "garrincha"
    case "CannonShot":
      return "cannonShot"
    case "KeeperReach":
      return "keeperReach"
    case "Substitution":
      return "substitution"
    case "Tireless":
      return "tireless"
    case "Captain":
      return "captain"
    case "PromotionPath":
      return "promotionPath"
    case "LongPasser":
      return "longPasser"
  }
}

const piece = <M>(
  h: Html.H<M>,
  kind: Kind,
  side: Piece["side"],
  cx: number,
  cy: number,
  scale: number,
  options: {
    readonly rotate?: number
    readonly extraClass?: string
  } = {}
) =>
  h.g.attrs({
    class: `glyph-piece glyph-piece-${side.toLowerCase()} ${
      options.extraClass ?? ""
    }`.trim(),
    transform:
      `translate(${cx} ${cy}) rotate(${options.rotate ?? 0}) scale(${scale}) translate(-50 -50)`
  }).children(
    h.ellipse.attrs({
      class: "glyph-piece-base",
      cx: "50",
      cy: "84",
      rx: "36",
      ry: "12"
    }),
    h.g.attrs({
      class: "glyph-piece-body",
      ...(kind === "Knight" && side === "Ivory"
        ? { transform: "translate(106 0) scale(-1 1)" }
        : {})
    }).children(
      ...figures[kind].map((d) => h.path.attrs({ d })),
      kind === "Bishop" &&
        h.path.attrs({ class: "glyph-piece-cut", d: "M56 28L45 44" }),
      kind === "Knight" &&
        h.circle.attrs({
          class: "glyph-piece-eye",
          cx: "53",
          cy: "34",
          r: "3"
        })
    )
  )

const ball = <M>(h: Html.H<M>, cx: number, cy: number, r: number) =>
  h.g.children(
    h.circle.attrs({
      class: "glyph-ball",
      cx: String(cx),
      cy: String(cy),
      r: String(r)
    }),
    h.path.attrs({
      class: "glyph-ball-spot",
      d: `M${cx - r * 0.35} ${cy - r * 0.15}l${r * 0.25} ${-r * 0.35}l${r * 0.35} ${r * 0.1}l${r * 0.1} ${r * 0.35}l${-r * 0.25} ${r * 0.3}l${-r * 0.4} ${-r * 0.1}z`
    })
  )

const star = (cx: number, cy: number, size: number) =>
  `M${cx} ${cy - size}l${size * 0.3} ${size * 0.7}l${size * 0.7} ${size * 0.3}l${-size * 0.7} ${size * 0.3}l${-size * 0.3} ${size * 0.7}l${-size * 0.3} ${-size * 0.7}l${-size * 0.7} ${-size * 0.3}l${size * 0.7} ${-size * 0.3}z`

const arrowHead = (x: number, y: number, angle: number, size = 3) => {
  const a1 = angle + 2.5
  const a2 = angle - 2.5
  return `M${x + Math.cos(a1) * size} ${y + Math.sin(a1) * size}L${x} ${y}L${x + Math.cos(a2) * size} ${y + Math.sin(a2) * size}`
}

const contents = <M>(h: Html.H<M>, name: IconName) => {
  const action = (d: string) => h.path.attrs({ class: "glyph-action", d })
  const thin = (d: string) => h.path.attrs({ class: "glyph-action glyph-thin", d })
  const fill = (d: string) => h.path.attrs({ class: "glyph-fill", d })
  const pus = (d: string) => h.path.attrs({ class: "glyph-action glyph-heavy", d })

  switch (name) {
    case "pawnPlus":
      return [
        thin("M5 14l4 2M4 23l5-1M24 26l3-2"),
        piece(h, "Pawn", "Ivory", 14, 17, 0.2),
        pus("M25 4v9M20.5 8.5h9"),
        fill(star(27, 22, 2.5))
      ]
    case "sideStep":
      return [
        thin("M6 27c6 2 14 2 20 0"),
        pus(`M2 8h9${arrowHead(2, 8, Math.PI)}`),
        pus(`M21 8h9${arrowHead(30, 8, 0)}`),
        piece(h, "Rook", "Ivory", 16, 17, 0.18),
        thin("M5 22l4 2M23 24l4-1")
      ]
    case "backStep":
      return [
        action("M27 9C17 3 6 8 7 19"),
        pus(arrowHead(7, 19, 1.9, 3.5)),
        thin("M26 23l4 3M22 26l4 2"),
        piece(h, "Knight", "Ivory", 17, 16, 0.19)
      ]
    case "checkersJump":
      return [
        action("M3 27C6 13 16 4 29 8"),
        pus(arrowHead(29, 8, -0.3, 3.5)),
        piece(h, "Pawn", "Ebony", 11, 22, 0.15),
        thin("M5 28l-2 2M8 29l-1 2"),
        piece(h, "Pawn", "Ivory", 21, 11, 0.15, { rotate: -8 }),
        thin("M12 8l-3-2M15 5l-2-2")
      ]
    case "ballTackle":
      return [
        thin("M2 22h5"),
        piece(h, "Pawn", "Ivory", 11, 17, 0.17),
        ball(h, 20, 25, 2.5),
        piece(h, "Pawn", "Ebony", 25, 15, 0.14, { rotate: 18 }),
        pus("M17 6v4M12 8l3 3M22 8l-3 3"),
        fill(star(17, 9, 2))
      ]
    case "offensiveTackle":
      return [
        thin("M2 23h5M3 19h4"),
        piece(h, "Knight", "Ivory", 11, 17, 0.18),
        piece(h, "Pawn", "Ebony", 25, 17, 0.14, { rotate: 22 }),
        pus("M18 5v5M12 7l4 4M24 7l-4 4"),
        fill(star(18, 8, 2.2))
      ]
    case "extraAction":
      return [
        piece(h, "Pawn", "Ivory", 20, 17, 0.17, { extraClass: "glyph-ghost" }),
        piece(h, "Pawn", "Ivory", 11, 17, 0.18),
        fill("M26 3l-6 10h4l-1 8 7-11h-4z"),
        thin("M5 27c5 2 12 2 18 0")
      ]
    case "dribbler":
      return [
        action("M3 19l4-7 4 4 4-7 4 3M19 12l3 3"),
        piece(h, "Pawn", "Ivory", 9, 17, 0.16),
        ball(h, 18, 26, 2.3),
        piece(h, "Pawn", "Ebony", 25, 16, 0.13)
      ]
    case "garrincha":
      return [
        action("M2 16l4-6 4 4 4-6 4 3"),
        action("M2 24l4-5 4 3 4-6 4 3"),
        piece(h, "Pawn", "Ivory", 8, 17, 0.16),
        ball(h, 18, 27, 2.2),
        piece(h, "Pawn", "Ebony", 24, 11, 0.11),
        piece(h, "Pawn", "Ebony", 26, 21, 0.11),
        fill(star(26, 5, 2.2)),
        fill(star(30, 16, 1.7))
      ]
    case "cannonShot":
      return [
        piece(h, "Queen", "Ivory", 8, 20, 0.16),
        action("M13 21L29 8"),
        pus(arrowHead(29, 8, -0.6, 3.6)),
        thin("M17 23l9-6M23 21l4-3M7 27l7 1"),
        ball(h, 23, 13, 3),
        fill(star(28, 4, 2)),
        thin("M26 17l2 1M20 6l1 2")
      ]
    case "keeperReach":
      return [
        thin("M2 27V5h9M2 10h4M2 15h4M2 20h4"),
        piece(h, "King", "Ivory", 12, 18, 0.18),
        action("M18 17C22 15 23 11 26 10"),
        ball(h, 26, 10, 2.7),
        pus("M24 4l2 2M29 5l-2 2M26 19l1-2"),
        fill(star(29, 14, 1.6))
      ]
    case "substitution":
      return [
        pus("M3 9h16M16 5l3 4-3 4"),
        pus("M29 24H13M16 20l-3 4 3 4"),
        piece(h, "Rook", "Ivory", 9, 15, 0.15),
        piece(h, "Knight", "Ivory", 23, 19, 0.15),
        thin("M5 21l4 1M23 27l4 1")
      ]
    case "tireless":
      return [
        piece(h, "Rook", "Ivory", 15, 16, 0.17),
        action("M5 24a11 5.5 0 1 0 21 1"),
        pus(arrowHead(26, 25, 1.2, 3)),
        pus("M26 4v4M21 6l3 2M30 6l-3 2"),
        fill(star(16, 7, 2))
      ]
    case "captain":
      return [
        piece(h, "Pawn", "Ivory", 5, 24, 0.1, { rotate: -10 }),
        piece(h, "Pawn", "Ivory", 27, 24, 0.1, { rotate: 10 }),
        action("M12 21C9 22 8 24 7 26"),
        pus(arrowHead(7, 26, 1.9, 2.4)),
        action("M20 21c3 1 4 3 5 5"),
        pus(arrowHead(25, 26, 1.2, 2.4)),
        piece(h, "Knight", "Ivory", 16, 16, 0.18),
        fill(star(25, 6, 3)),
        thin("M8 5l2 2M23 11l2-2")
      ]
    case "promotionPath":
      return [
        action("M13 25L29 9"),
        pus(arrowHead(29, 9, -0.8, 3.5)),
        piece(h, "Pawn", "Ivory", 9, 20, 0.16),
        fill("M22 7l1.3-4 2.7 3 2.7-3 1.3 4z"),
        thin("M18 21l3-3M23 16l2-2M29 27v-3M5 9l2 1")
      ]
    case "longPasser":
      return [
        piece(h, "King", "Ivory", 9, 21, 0.17),
        action("M11 16C15 5 25 4 29 10"),
        pus(arrowHead(29, 10, 0.9, 3.2)),
        ball(h, 25, 8, 2.8),
        thin("M4 28c7 1 14-1 20-5M19 15l3-1M21 20l4-1"),
        fill(star(28, 17, 1.8))
      ]
    case "replace":
      return [
        action("M4 25a12 12 0 0 1 2-18"),
        pus(arrowHead(7, 6, -0.4, 3)),
        action("M28 7a12 12 0 0 1-2 18"),
        pus(arrowHead(25, 26, 2.7, 3)),
        piece(h, "Pawn", "Ivory", 10, 16, 0.14),
        piece(h, "Queen", "Ivory", 23, 18, 0.14),
        fill(star(15, 8, 1.8))
      ]
    case "merge":
      return [
        thin("M3 24l5-3M3 8l4 3"),
        piece(h, "Knight", "Ivory", 10, 17, 0.15),
        piece(h, "Bishop", "Ivory", 23, 17, 0.15),
        action("M9 14l4 3M23 14l-4 3"),
        fill(star(16, 15, 4)),
        pus("M16 5v3M16 22v3"),
        thin("M21 24l4 2M28 8l-3 3")
      ]
    case "rangeMove":
      return [
        pus(`M16 2v6M13 5l3-3 3 3`),
        pus(`M16 24v6M13 27l3 3 3-3`),
        pus(`M2 16h6M5 13l-3 3 3 3`),
        pus(`M24 16h6M27 13l3 3-3 3`),
        piece(h, "Rook", "Ivory", 16, 17, 0.17),
        fill(star(27, 27, 1.6))
      ]
    case "rangePass":
      return [
        piece(h, "Pawn", "Ivory", 9, 18, 0.16),
        ball(h, 17, 25, 2.4),
        action("M12 16C17 10 22 8 26 8"),
        pus(arrowHead(26, 8, -0.2, 2.8)),
        action("M14 20c5 2 10 2 14-1"),
        pus(arrowHead(28, 19, 0.4, 2.8)),
        h.rect.attrs({
          class: "glyph-target",
          x: "24.5",
          y: "6.5",
          width: "3.5",
          height: "3.5",
          rx: "1"
        }),
        h.rect.attrs({
          class: "glyph-target",
          x: "26.5",
          y: "17.5",
          width: "3.5",
          height: "3.5",
          rx: "1"
        })
      ]
    case "rangeTackle":
      return [
        thin("M2 21h5"),
        piece(h, "Knight", "Ivory", 13, 17, 0.17),
        action("M5 12l4 2"),
        h.circle.attrs({
          class: "glyph-action glyph-heavy",
          cx: "23",
          cy: "15",
          r: "5"
        }),
        pus("M23 7v3M23 20v3M15 15h3M28 15h3"),
        fill(star(23, 15, 2.2))
      ]
    case "extraOrder":
      return [
        piece(h, "Pawn", "Ivory", 10, 18, 0.17),
        h.circle.attrs({
          class: "glyph-action glyph-heavy",
          cx: "24",
          cy: "9",
          r: "5.5"
        }),
        pus("M24 4.5v9M19.5 9h9"),
        fill(star(25, 22, 2)),
        h.circle.attrs({ class: "glyph-fill", cx: "8", cy: "28", r: "1.3" }),
        h.circle.attrs({ class: "glyph-fill", cx: "13", cy: "28", r: "1.3" })
      ]
    case "reroll":
      return [
        h.g.attrs({ transform: "rotate(-12 14 17)" }).children(
          h.rect.attrs({
            class: "glyph-action glyph-heavy",
            x: "6",
            y: "9",
            width: "16",
            height: "16",
            rx: "3"
          }),
          ...[
            [10, 13],
            [18, 13],
            [14, 17],
            [10, 21],
            [18, 21]
          ].map(([x, y]) =>
            h.circle.attrs({
              class: "glyph-fill",
              cx: String(x),
              cy: String(y),
              r: "1.2"
            })
          )
        ),
        action("M23 5a12 12 0 0 1 5 9"),
        pus(arrowHead(28, 14, 1.1, 3)),
        action("M3 22a12 12 0 0 1 1-8"),
        pus(arrowHead(4, 14, -1.2, 3)),
        fill(star(27, 24, 2.2)),
        fill(star(6, 7, 1.7))
      ]
    case "king":
      return [piece(h, "King", "Ivory", 16, 17, 0.24)]
    case "queen":
      return [piece(h, "Queen", "Ivory", 16, 17, 0.24)]
    case "rook":
      return [piece(h, "Rook", "Ivory", 16, 17, 0.24)]
    case "bishop":
      return [piece(h, "Bishop", "Ivory", 16, 17, 0.24)]
    case "knight":
      return [piece(h, "Knight", "Ivory", 16, 17, 0.24)]
    case "pawn":
      return [piece(h, "Pawn", "Ivory", 16, 17, 0.24)]
    case "random":
      return [
        piece(h, "Pawn", "Ivory", 11, 19, 0.15, { rotate: -8 }),
        piece(h, "Pawn", "Ebony", 22, 17, 0.15, { rotate: 10 }),
        fill(star(16, 7, 2.8)),
        fill(star(28, 8, 1.6)),
        thin("M4 9l3 2M27 27l3-2")
      ]
    case "soundOn":
      return [
        fill("M4 12h5l8-7v22l-8-7H4z"),
        pus("M21 12a6 6 0 0 1 0 8M25 8a12 12 0 0 1 0 16")
      ]
    case "soundOff":
      return [fill("M4 12h5l8-7v22l-8-7H4z"), pus("M22 12l8 8M30 12l-8 8")]
    case "trophy":
      return [
        fill("M10 5h12v7a6 6 0 0 1-12 0z"),
        action("M10 8H5a5 5 0 0 0 5 5M22 8h5a5 5 0 0 1-5 5"),
        pus("M16 18v6M11 27h10"),
        fill(star(16, 10, 2.2))
      ]
  }
}

export const Glyph = <M>(h: Html.H<M>, name: IconName) =>
  h.svg.class("glyph").attrs({
    viewBox: "0 0 32 32",
    "aria-hidden": "true"
  }).children(contents(h, name))

export const UpgradeIcon = <M>(h: Html.H<M>, upgrade: Upgrade) => {
  const badge = upgrade._tag === "Replace" || upgrade._tag === "Merge"
    ? kindIconName(upgrade.kind)
    : undefined
  return h.span.class("upgrade-icon").children(
    Glyph(h, baseIconName(upgrade)),
    badge !== undefined &&
      h.span.class("glyph-badge").children(Glyph(h, badge))
  )
}
