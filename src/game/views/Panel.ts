import type { Html } from "@effect/ui/html"
import { forward, type Side } from "../../domain/Board.ts"
import { abilityNames, abilityTexts, rangeKeys, rangeNames } from "../../domain/Career.ts"
import { managerOf } from "../../domain/Managers.ts"
import type { Match } from "../../domain/Match.ts"
import {
  type Form,
  guardOffsetsFor,
  hasAbility,
  type Kind,
  movePatternsFor,
  NO_RANGES,
  type Offset,
  otherKindsOf,
  passPatternsFor,
  type Pattern,
  type Piece,
  profiles,
  type Ranges
} from "../../domain/Piece.ts"
import {
  BLOCK_CHANCE,
  gridOf,
  holdsBall,
  interceptorsOf,
  isDown,
  kicksFor,
  longPassFor,
  pieceById,
  shotLinesFor,
  shotOdds
} from "../../domain/Rules.ts"
import { GameDef, type GameModel } from "../GameDef.ts"
import { pieceAt, selectedPiece, targetAt } from "../state.ts"
import type { Target } from "../targets.ts"
import {
  abilityIconName,
  Glyph,
  rangeIconName,
  type IconName
} from "./Icons.ts"
import { Figure } from "./Token.ts"

const offsetsOf = (pattern: Pattern): ReadonlyArray<Offset> =>
  pattern._tag === "Leap"
    ? pattern.offsets
    : pattern.directions.flatMap(([dx, dy]) =>
      Array.from(
        { length: Math.min(pattern.range, 4) },
        (_, step): Offset => [dx * (step + 1), dy * (step + 1)]
      )
    )

/** A 9 × 9 chart of where a piece runs, passes and tackles from the middle. */
export const PatternChart = <M>(h: Html.H<M>, kind: Kind, side: Side) =>
  chart(h, { kinds: [kind], ranges: NO_RANGES }, side, `How the ${kind} runs, passes and tackles`)

const chart = <M>(
  h: Html.H<M>,
  form: Form,
  side: Side,
  label: string
) => {
  const key = ([dx, dy]: Offset) => `${dx},${dy}`
  const runs = new Set(movePatternsFor(form).flatMap(offsetsOf).map(key))
  const guards = new Set(guardOffsetsFor(form).map(key))
  const passes = new Set(passPatternsFor(form).flatMap(offsetsOf).map(key))
  const cells = Array.from({ length: 81 }, (_, index) => {
    const column = index % 9
    const row = Math.floor(index / 9)
    return { column, row, offset: [(column - 4) * forward(side), row - 4] as const }
  })
  return h.svg.class("chart").attrs({
    viewBox: "0 0 90 90",
    role: "img",
    "aria-label": label
  }).children(
    cells.flatMap(({ column, offset, row }) => {
      const x = column * 10
      const y = row * 10
      const id = key(offset)
      return [
        h.rect.attrs({
          x: String(x + 0.5),
          y: String(y + 0.5),
          width: "9",
          height: "9",
          rx: "1.5",
          class: id === "0,0"
            ? "chart-self"
            : runs.has(id)
            ? "chart-run"
            : "chart-empty"
        }),
        passes.has(id) &&
        h.circle.attrs({
          cx: String(x + 5),
          cy: String(y + 5),
          r: "1.7",
          class: "chart-pass"
        }),
        guards.has(id) &&
        h.rect.attrs({
          x: String(x + 1.3),
          y: String(y + 1.3),
          width: "7.4",
          height: "7.4",
          rx: "1",
          class: "chart-guard"
        })
      ]
    })
  )
}

export const ChartLegend = <M>(h: Html.H<M>) =>
  h.ul.class("legend").children(
    h.li.class("legend-run").children("Runs"),
    h.li.class("legend-pass").children("Passes"),
    h.li.class("legend-guard").children("Tackles and cuts passes")
  )

const statNames = (piece: Piece) =>
  [
    ["Pass", piece.stats.pass],
    ["Shot", piece.stats.shot],
    [piece.kind === "King" ? "Save" : "Defence", piece.stats.defence]
  ] as const

const condition = (match: Match, piece: Piece): string | null => {
  if (isDown(match, piece)) {
    return piece.side === match.side
      ? "On the grass. Misses this turn."
      : "On the grass. Guards nothing."
  }
  if (piece.side !== match.side) return null
  const extra = hasAbility(piece, "ExtraAction")
  const ranOut = piece.ran && (!extra || piece.ranAgain)
  const playedOut = piece.played && (!extra || piece.playedAgain)
  if (ranOut && playedOut) return "Has run and played this turn."
  if (ranOut) return "Has run. Can still play the ball or tackle."
  if (playedOut) return "Has played. Can still run."
  return null
}

const traitsOf = (
  piece: Piece
): ReadonlyArray<{
  readonly label: string
  readonly text: string
  readonly icon: IconName
}> => [
  ...piece.abilities.map((ability) => ({
    label: abilityNames[ability],
    text: abilityTexts[ability],
    icon: abilityIconName(ability)
  })),
  ...(Object.entries(rangeKeys) as ReadonlyArray<[keyof typeof rangeKeys, keyof Ranges]>)
    .filter(([, key]) => piece.ranges[key] > 0)
    .map(([name, key]) => ({
      label: `${rangeNames[name]} +${piece.ranges[key]}`,
      text: `One square more of ${rangeNames[name]}.`,
      icon: rangeIconName(name)
    })),
  ...(piece.ranges.shot > 0
    ? [{
      label: `Cannon shot +${piece.ranges.shot}`,
      text: "Its shots reach two squares further per Cannon shot.",
      icon: "cannonShot" as const
    }]
    : [])
]

const pieceCard = GameDef.fragment((h, match: Match, piece: Piece) => {
  const state = condition(match, piece)
  const traits = traitsOf(piece)
  const roles = piece.kinds.map((kind) => profiles[kind].role).join(" / ")
  const forms = piece.kinds.join(" + ")
  return h.section.class("card", `card-${piece.side.toLowerCase()}`)
    .attr("aria-label", piece.name).children(
      h.div.class("card-head").children(
        h.div.class("portrait", `piece-${piece.side.toLowerCase()}`).children(
          Figure(h, piece.kind, piece.side, otherKindsOf(piece))
        ),
        h.div(
          h.h2(piece.name),
          h.p.class("card-role").children(`${roles} · ${forms}`)
        )
      ),
      h.div.class("card-body").children(
        h.dl.class("stats").children(
          statNames(piece).map(([name, value]) =>
            h.div.children(
              h.dt(name),
              h.dd.children(
                h.span.class("bar").style({ "--value": String(value) }),
                String(value)
              )
            )
          )
        ),
        chart(
          h,
          piece,
          piece.side,
          `How ${piece.name} runs, passes and tackles`
        )
      ),
      ChartLegend(h),
      traits.length > 0 && h.ul.class("traits").children(
        traits.map(({ icon, label, text }) =>
          h.li.class("trait").attr("title", text).children(
            h.span.class("trait-icon").children(Glyph(h, icon)),
            label
          )
        )
      ),
      h.p.class("card-note").children(state ?? profiles[piece.kind].summary)
    )
})

interface Factor {
  readonly label: string
  readonly value: string
}

/** The sums behind a percentage, in the order the dice settle them. */
const factorsOf = (
  match: Match,
  piece: Piece,
  target: Target
): ReadonlyArray<Factor> => {
  const { step } = target
  switch (step._tag) {
    case "Shoot": {
      const line = shotLinesFor(gridOf(match), piece).find((line) =>
        line.target.y === step.target.y
      )
      if (line === undefined) return []
      const { keeper, onTarget, save } = shotOdds(match, piece, line)
      return [
        { label: "On target", value: `${onTarget}%` },
        ...line.blockers.filter((blocker) => !isDown(match, blocker)).map(
          (blocker) => ({
            label: `${blocker.name} blocks`,
            value: `${BLOCK_CHANCE}%`
          })
        ),
        {
          label: save > 0 && keeper ? `${keeper.name} saves` : "Keeper out of reach",
          value: `${save}%`
        }
      ]
    }
    case "Pass": {
      const kick = kicksFor(match, gridOf(match), piece).find(({ tile }) =>
        tile.x === step.to.x && tile.y === step.to.y
      )
      return kick === undefined ? [] : interceptorsOf(match, piece, kick).map(
        ({ chance, piece }) => ({ label: `${piece.name} cuts it`, value: `${chance}%` })
      )
    }
    case "Clear": {
      if (step.to === null) return []
      const kick = longPassFor(match, piece, step.to)
      return kick === undefined ? [] : interceptorsOf(match, piece, kick).map(
        ({ chance, piece }) => ({ label: `${piece.name} cuts it`, value: `${chance}%` })
      )
    }
    default:
      return []
  }
}

export const titles: Record<Target["kind"], string> = {
  run: "Run",
  pass: "Pass",
  shoot: "Shot",
  tackle: "Tackle",
  clear: "Long pass"
}

const stakes: Partial<Record<Target["kind"], string>> = {
  shoot: "A shot ends your turn.",
  tackle: "Always wins the ball. They are on the grass until after their next turn.",
  clear: "An aimed clearance towards the halfway line, cut out like a pass."
}

const stakeOf = (match: Match, target: Target): string | undefined => {
  if (target.kind === "tackle" && target.step._tag === "Tackle") {
    const victim = pieceById(match, target.step.on)
    return victim !== undefined && holdsBall(match, victim)
      ? stakes.tackle
      : "Knocks them down until after their next turn."
  }
  return stakes[target.kind]
}

const forecast = GameDef.fragment((h, match: Match, piece: Piece, target: Target) =>
  h.section.class("forecast", `forecast-${target.kind}`)
    .attr("aria-label", "Forecast").children(
      h.div.class("forecast-head").children(
        h.h2(titles[target.kind]),
        h.p.class("forecast-chance").children(`${target.chance}%`)
      ),
      h.dl(
        factorsOf(match, piece, target).map(({ label, value }) =>
          h.div.children(h.dt(label), h.dd(value))
        )
      ),
      stakeOf(match, target) !== undefined && h.p(stakeOf(match, target)!)
    )
)

export const panel = GameDef.fragment((h, model: GameModel) => {
  const { cursor, match } = model
  const selected = selectedPiece(model)
  const target = targetAt(model, cursor)
  const shown = (cursor === null ? undefined : pieceAt(model, cursor)) ?? selected
  return h.aside.class("panel").children(
    shown === undefined
      ? h.section.class("card card-empty").children(
        h.h2("Choose a piece"),
        h.p(
          "Each piece runs once and plays once a turn, in either order. You have five orders to share between them."
        )
      )
      : pieceCard(h, match, shown),
    selected !== undefined && target !== undefined && target.kind !== "run" &&
      forecast(h, match, selected, target),
    h.section.class("log").attr("aria-label", "Commentary").children(
      h.h2("Commentary"),
      model.log.length === 0
        ? h.p.class("log-empty").children("Nothing to report yet.")
        : h.ol.children(
          model.log.map((entry) =>
            h.li.key(String(entry.id)).class(`log-${entry.tone}`).children(
              h.span.class("log-minute", `is-${entry.side.toLowerCase()}`)
                .children(`${entry.minute}′`),
              h.span.class("log-text").children(
                entry.tone === "rival" && h.props.manager !== undefined
                  ? [
                    h.span.class("log-speaker").children(
                      `${managerOf(h.props.manager).shortName}: `
                    ),
                    entry.text
                  ]
                  : entry.text
              )
            )
          )
        )
    )
  )
})
