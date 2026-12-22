import type { Html } from "@effect/ui/html"
import type { Kind, Piece } from "../../domain/Piece.ts"

/** Chess silhouettes on a 100 × 100 square, standing on a table-football base. */
export const figures: Record<Kind, ReadonlyArray<string>> = {
  King: [
    "M46 4h8v8h8v7h-8v9h-8v-9h-8v-7h8z",
    "M50 31c15-11 33 1 23 18l-9 14H36L27 49c-10-17 8-29 23-18z",
    "M36 66h28c1 8 5 12 10 16H26c5-4 9-8 10-16z"
  ],
  Queen: [
    "M50 6a5.500 5.500 0 1 1-.1 0zM24 15a5 5 0 1 1-.1 0zM76 15a5 5 0 1 1-.1 0z",
    "M24 24l14 15 12-23 12 23 14-15-9 36H33z",
    "M34 63h32c1 9 5 14 10 19H24c5-5 9-10 10-19z"
  ],
  Rook: [
    "M27 16h11v8h7v-8h10v8h7v-8h11v20l-8 7H35l-8-7z",
    "M36 46h28v18H36z",
    "M34 67h32l9 15H25z"
  ],
  Bishop: [
    "M50 4a6 6 0 1 1-.1 0z",
    "M50 17c16 10 22 25 12 40H38c-10-15-4-30 12-40z",
    "M37 60h26c1 10 6 16 12 22H25c6-6 11-12 12-22z"
  ],
  Knight: [
    "M66 82c0-17-9-23-11-33-7 1-11 8-19 7-6-1-8-7-5-11l14-20c2-4 5-6 8-7l1-10 10 8c16 5 23 21 20 40-2 11-5 17-5 26z",
    "M31 82h48v-3H31z"
  ],
  Pawn: [
    "M50 20a14 14 0 1 1-.1 0z",
    "M35 49h30v7H35z",
    "M41 58h18c1 11 7 17 14 24H27c7-7 13-13 14-24z"
  ]
}

const knightMirror = (kind: Kind, side: Piece["side"]) =>
  kind === "Knight" && side === "Ivory"
    ? { transform: "translate(106 0) scale(-1 1)" }
    : {}

const badgeGeometry = (index: number, count: number) => {
  const r = count === 1 ? 16 : count === 2 ? 13 : count === 3 ? 10 : 8
  const gap = 2
  return {
    cx: 94 - r - index * (2 * r + gap),
    cy: 94 - r,
    r,
    scale: r / 65
  }
}

const Badge = <M>(
  h: Html.H<M>,
  other: Kind,
  side: Piece["side"],
  index: number,
  count: number
) => {
  const { cx, cy, r, scale } = badgeGeometry(index, count)
  return h.g.attrs({ class: "figure-badge" }).children(
    h.circle.attrs({
      class: "figure-badge-disc",
      cx: String(cx),
      cy: String(cy),
      r: String(r)
    }),
    h.g.attrs({
      class: "figure-badge-piece",
      transform:
        `translate(${cx} ${cy}) scale(${scale}) translate(-50 -50)`
    }).children(
      h.g.attrs(knightMirror(other, side)).children(
        ...figures[other].map((d) => h.path.attrs({ d }))
      )
    )
  )
}

export const Figure = <M>(
  h: Html.H<M>,
  kind: Kind,
  side: Piece["side"],
  otherKinds: ReadonlyArray<Kind> = []
) =>
  h.svg.class("figure").attrs({ viewBox: "0 0 100 100", "aria-hidden": "true" })
    .children(
      h.ellipse.attrs({
        class: "figure-base",
        cx: "50",
        cy: "84",
        rx: "36",
        ry: "12"
      }),
      h.g.attrs({
        class: "figure-body",
        ...knightMirror(kind, side)
      }).children(
        ...figures[kind].map((d) => h.path.attr("d", d)),
        kind === "Bishop" &&
          h.path.attrs({ class: "figure-cut", d: "M56 28L45 44" }),
        kind === "Knight" &&
          h.circle.attrs({ class: "figure-eye", cx: "53", cy: "34", r: "3" })
      ),
      ...otherKinds.map((other, index) =>
        Badge(h, other, side, index, otherKinds.length)
      )
    )
