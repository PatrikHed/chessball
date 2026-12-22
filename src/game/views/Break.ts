import { opponent } from "../../domain/Board.ts"
import { pieceById } from "../../domain/Rules.ts"
import { GameDef, GameMessage, type GameModel } from "../GameDef.ts"

/** Covers the pitch after a goal, at half-time and at full-time. */
export const matchBreak = GameDef.fragment((h, { match }: GameModel) => {
  const { score, status } = match
  if (status._tag === "Playing") return null
  const result = `${score.Ivory} – ${score.Ebony}`
  const career = h.props.career

  const [title, detail] = status._tag === "Scored"
    ? [
      "Goal!",
      `${pieceById(match, status.by)?.name ?? ""} puts ${status.side} on the scoresheet.`
    ]
    : status._tag === "HalfTime"
    ? ["Half-time", `${opponent(match.firstKickOff)} kick off the second half.`]
    : score.Ivory === score.Ebony
    ? ["Stalemate", "Honours even at the final whistle."]
    : [
      "Checkmate",
      `${score.Ivory > score.Ebony ? "Ivory" : "Ebony"} win the match.`
    ]

  const isCareerEnd = status._tag === "FullTime" && career !== undefined
  const careerWon = score.Ivory > score.Ebony
  const moreRounds = career !== undefined &&
    career.round + 1 < career.rounds

  return h.div.class("break", `break-${status._tag.toLowerCase()}`)
    .attr("role", "status").children(
      h.p.class("break-title").children(title),
      h.p.class("break-score").children(result),
      h.p(detail),
      isCareerEnd &&
        h.p.class("break-detail").children(
          careerWon
            ? moreRounds
              ? `Round ${career.round + 1} of ${career.rounds} is yours.`
              : "The gauntlet is yours."
            : "The run ends here."
        ),
      h.div.class("break-actions").children(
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
