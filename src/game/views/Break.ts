import { opponent } from "../../domain/Board.ts"
import { managerOf } from "../../domain/Managers.ts"
import { matchWinner } from "../../domain/Match.ts"
import { pieceById } from "../../domain/Rules.ts"
import { GameDef, GameMessage, type GameModel } from "../GameDef.ts"
import { restarter } from "../../online/Protocol.ts"
import { goalShow } from "./GoalShow.ts"
import { onlineBreak, rematchActions } from "./Online.ts"
import { penalties as penaltyScreen } from "./Penalties.ts"
import { latestRivalLine } from "./Rivalry.ts"

/** Covers the pitch after a goal, at half-time, during penalties and at full-time. */
export const matchBreak = GameDef.fragment((h, model: GameModel) => {
  const { match, online } = model
  const covered = onlineBreak(h, model)
  if (covered !== null) return covered
  const { score, status, penalties } = match
  if (status._tag === "Playing") return null
  if (status._tag === "Penalties") return penaltyScreen(h, model)
  if (status._tag === "Scored" && h.props.broadcast === true) {
    return goalShow(h, model)
  }
  const career = h.props.career
  const winner = matchWinner(match)
  const kicksTaken = penalties.kicks.length > 0
  const result = kicksTaken
    ? `${score.Ivory} – ${score.Ebony} (${penalties.score.Ivory} – ${penalties.score.Ebony} on penalties)`
    : `${score.Ivory} – ${score.Ebony}`

  const [title, detail] = status._tag === "Scored"
    ? [
      "Goal!",
      `${pieceById(match, status.by)?.name ?? ""} puts ${status.side} on the scoresheet.`
    ]
    : status._tag === "HalfTime"
    ? ["Half-time", `${opponent(match.firstKickOff)} kick off the second half.`]
    : winner !== null && score.Ivory === score.Ebony
    ? ["Checkmate", `${winner} win the match on penalties.`]
    : score.Ivory === score.Ebony
    ? ["Stalemate", "Honours even at the final whistle."]
    : [
      "Checkmate",
      `${score.Ivory > score.Ebony ? "Ivory" : "Ebony"} win the match.`
    ]

  const isCareerEnd = status._tag === "FullTime" && career !== undefined
  const careerWon = winner === "Ivory"
  const moreRounds = career !== undefined &&
    career.round + 1 < career.rounds
  const manager = h.props.manager
  const quip = manager === undefined ? undefined : latestRivalLine(model)

  return h.div.class("break", `break-${status._tag.toLowerCase()}`)
    .attr("role", "status").children(
      h.p.class("break-title").children(title),
      h.p.class("break-score").children(result),
      h.p(detail),
      manager !== undefined && quip !== undefined &&
        h.p.class("break-quip").children(
          h.span.class("break-speaker").children(
            `${managerOf(manager).shortName}: `
          ),
          quip.text
        ),
      isCareerEnd &&
        h.p.class("break-detail").children(
          careerWon
            ? moreRounds
              ? `Round ${career.round + 1} of ${career.rounds} is yours.`
              : "The gauntlet is yours."
            : "The run ends here."
        ),
      online !== null && status._tag === "FullTime"
        ? rematchActions(h, model)
        : online !== null && restarter(match) !== online.side
        ? h.p.class("break-detail").children("Your opponent kicks off in a moment.")
        : h.div.class("break-actions").children(
          status._tag === "FullTime" && career === undefined
            ? h.button.attr("type", "button").class("button button-quiet")
              .on("click", GameMessage.ClickedLeave()).children("Change set-up")
            : null,
          h.button.attr("type", "button").class("button button-primary")
            .on("click", GameMessage.RequestedRestart()).children(
              isCareerEnd
                ? careerWon && moreRounds ? "Choose upgrade" : "Finish run"
                : status._tag === "FullTime"
                ? "Play again"
                : "Kick off"
            )
        )
    )
})
