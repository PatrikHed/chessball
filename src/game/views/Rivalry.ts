import type { Html } from "@effect/ui/html"
import { type Manager, managerOf } from "../../domain/Managers.ts"
import { type RivalryRecord, rivalrySummary } from "../../domain/Rivalry.ts"
import { GameDef, type GameModel, GameMessage, type LogEntry } from "../GameDef.ts"
import { Glyph } from "./Icons.ts"

type CrestSize = "small" | "medium" | "large"

export const RivalCrest = <M>(
  h: Html.H<M>,
  manager: Manager,
  size: CrestSize = "medium"
) =>
  h.span.class("manager-crest", `crest-${size}`)
    .style({ "--manager": manager.colour })
    .attr("aria-hidden", "true").children(manager.crest)

export const RivalTraits = <M>(h: Html.H<M>, manager: Manager) =>
  h.div.class("rival-traits").children(
    h.div.class("rival-trait-group").children(
      h.span.class("rival-trait-label").children("Watch for"),
      ...manager.strengths.map((tag) =>
        h.span.class("rival-tag").children(tag)
      )
    ),
    h.div.class("rival-trait-group").children(
      h.span.class("rival-trait-label", "is-edge").children("How to hurt them"),
      h.span.class("rival-tag", "is-edge").children(manager.edge)
    )
  )

export const rivalDossier = <M>(
  h: Html.H<M>,
  manager: Manager,
  record: RivalryRecord | undefined
) =>
  h.aside.class("rival-dossier").style({ "--manager": manager.colour })
    .attr("aria-label", `${manager.name}, ${manager.moniker}`).children(
      h.div.class("rival-head").children(
        RivalCrest(h, manager, "large"),
        h.div.children(
          h.h2.class("rival-name").children(manager.name),
          h.p.class("rival-moniker").children(
            manager.moniker,
            h.span.class("rival-level").children(manager.level)
          )
        )
      ),
      h.p.class("rival-quote").children(manager.quote),
      h.p.class("rival-report").children(manager.report),
      RivalTraits(h, manager),
      h.p.class("rivalry-line").children(
        h.span.class("rivalry-mark").children(Glyph(h, "trophy")),
        rivalrySummary(manager.id, record)
      )
    )

export const latestRivalLine = (model: GameModel): LogEntry | undefined =>
  model.log.find((entry) => entry.tone === "rival")

export const rivalBriefing = GameDef.fragment((h, model: GameModel) => {
  const managerId = h.props.manager
  if (managerId === undefined || !model.briefing) return null
  const manager = managerOf(managerId)
  const career = h.props.career
  const kicker = career === undefined
    ? "Ebony manager"
    : `Round ${career.round + 1} of ${career.rounds} · Ebony manager`
  return h.div.class("break", "break-briefing").attr("role", "dialog")
    .attr("aria-label", "Scouting report").children(
      h.div.class("briefing-card").style({ "--manager": manager.colour })
        .children(
          h.p.class("briefing-kicker").children(kicker),
          h.div.class("briefing-head").children(
            RivalCrest(h, manager, "large"),
            h.div.children(
              h.h2.class("briefing-name").children(manager.name),
              h.p.class("briefing-moniker").children(
                `${manager.moniker} · ${manager.level}`
              )
            )
          ),
          h.p.class("briefing-quote").children(manager.quote),
          h.p.class("briefing-report").children(manager.report),
          RivalTraits(h, manager),
          h.div.class("briefing-footer").children(
            h.p.class("briefing-rivalry").children(
              rivalrySummary(manager.id, h.props.record)
            ),
            h.button.attr("type", "button").class(
              "button button-primary briefing-start"
            ).on("click", GameMessage.DismissedBriefing()).children(
              "Into the match"
            )
          )
        )
    )
})

export const rivalDugout = GameDef.fragment((h, model: GameModel) => {
  const managerId = h.props.manager
  if (managerId === undefined) return null
  const manager = managerOf(managerId)
  const latest = latestRivalLine(model)
  return h.div.class("dugout").style({ "--manager": manager.colour })
    .children(
      RivalCrest(h, manager, "medium"),
      h.div.class("dugout-id").children(
        h.span.class("dugout-role").children("Ebony manager"),
        h.span.class("dugout-name").children(manager.name),
        h.span.class("dugout-moniker").children(manager.moniker)
      ),
      h.p.key(`quip-${latest?.id ?? "greeting"}`).class("dugout-quote")
        .attr("aria-live", "polite").children(
          latest?.text ?? manager.lines.Greeting
        )
    )
})
