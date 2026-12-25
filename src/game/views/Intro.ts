import type { Html } from "@effect/ui/html"
import type { Side } from "../../domain/Board.ts"
import { type Match, minutesPerTurn, type Pace } from "../../domain/Match.ts"
import { otherKindsOf, profiles } from "../../domain/Piece.ts"
import {
  GameDef,
  GameMessage,
  type GameModel,
  type Opponent
} from "../GameDef.ts"
import { Figure } from "./Token.ts"

const rivals: Record<Opponent, string> = {
  Amateur: "Ivory vs Amateur",
  Professional: "Ivory vs Professional",
  Grandmaster: "Ivory vs Grandmaster",
  Friend: "Two players, one screen",
  Online: "Ivory vs Ebony"
}

const paces: Record<Pace, string> = {
  Blitz: "Blitz",
  Rapid: "Rapid",
  Classical: "Classical"
}

const teamSheet = <M>(h: Html.H<M>, match: Match, side: Side) =>
  h.section.class("intro-team", `intro-team-${side.toLowerCase()}`).children(
    h.h3.class("intro-team-name").children(side),
    h.ul.class("intro-squad").children(
      match.pieces.filter((piece) => piece.side === side).map((piece) =>
        h.li.key(piece.id).class("intro-player").children(
          h.span.class(
            "intro-figure",
            `piece-${piece.side.toLowerCase()}`
          ).children(
            Figure(h, piece.kind, piece.side, otherKindsOf(piece))
          ),
          h.span.class("intro-name").children(piece.name),
          h.span.class("intro-role").children(profiles[piece.kind].role)
        )
      )
    )
  )

export const matchIntro = GameDef.fragment((h, model: GameModel) => {
  if (!model.intro || h.props.broadcast !== true) return null
  const { match } = model
  const career = h.props.career
  const kicker = career === undefined
    ? "Matchday"
    : `Career · Round ${career.round + 1} of ${career.rounds}`
  const minutes = minutesPerTurn[match.pace]
  return h.div.class("intro").attrs({
    role: "dialog",
    "aria-label": "Matchday"
  }).children(
    h.div.class("intro-card").children(
      h.div.class("intro-top").children(
        h.span.class("live-badge").children(
          h.span.class("live-dot"),
          "Live"
        ),
        h.span.class("intro-kicker").children(kicker)
      ),
      h.h2.class("intro-title").children(
        h.span.class("intro-side", "intro-side-ivory").children("Ivory"),
        h.span.class("intro-vs").children("vs"),
        h.span.class("intro-side", "intro-side-ebony").children("Ebony")
      ),
      h.p.class("intro-meta").children(
        `${rivals[h.props.opponent]} · ${paces[match.pace]} · ${minutes} minutes a turn`
      ),
      h.div.class("intro-teams").children(
        teamSheet(h, match, "Ivory"),
        teamSheet(h, match, "Ebony")
      ),
      h.div.class("intro-actions").children(
        h.button.attr("type", "button")
          .class("button button-primary button-large")
          .on("click", GameMessage.StartedMatch()).children("Kick off"),
        h.span.class("intro-hint").children("or press Enter")
      )
    )
  )
})
