import { opponent, type Side } from "../../domain/Board.ts"
import {
  matchWinner,
  PENALTY_KICKS,
  PenaltyDirection,
  penaltyKeeperId,
  penaltyShooterId
} from "../../domain/Match.ts"
import { pieceById } from "../../domain/Rules.ts"
import { GameDef, GameMessage, type GameModel } from "../GameDef.ts"

const directionNames: Record<PenaltyDirection, string> = {
  Left: "left",
  Center: "center",
  Right: "right"
}

const penaltiesScreen = GameDef.fragment((h, model: GameModel) => {
  const { match } = model
  const { penalties, score } = match
  const side = match.side
  const humanShoots = h.props.opponent === "Friend" || side === "Ivory"
  const shooter = pieceById(match, penaltyShooterId(match, side))?.name ?? side
  const keeper = pieceById(match, penaltyKeeperId(match, opponent(side)))?.name ??
    opponent(side)
  const last = penalties.kicks.at(-1)
  const taken = (team: Side) =>
    penalties.kicks.filter((kick) => kick.side === team).length
  const suddenDeath = taken("Ivory") >= PENALTY_KICKS &&
    taken("Ebony") >= PENALTY_KICKS &&
    penalties.score.Ivory === penalties.score.Ebony

  const dots = (team: Side) => {
    const kicks = penalties.kicks.filter((kick) => kick.side === team)
    const count = Math.max(PENALTY_KICKS, kicks.length)
    return h.ol.class("penalty-dots").children(
      Array.from({ length: count }, (_, index) => {
        const kick = kicks[index]
        return h.li.key(`penalty-${team}-${index}`).class(
          "penalty-mark",
          kick === undefined ? "is-pending" : kick.scored ? "is-scored" : "is-saved"
        ).children(kick === undefined ? null : kick.scored ? "●" : "×")
      })
    )
  }

  const instruction = humanShoots
    ? h.props.opponent === "Friend"
      ? `${side} to shoot: pick left, center or right.`
      : `${shooter} steps up. Pick left, center or right.`
    : `${shooter} shoots for ${side}. Guess where ${keeper} should dive.`

  const outcome = last === undefined
    ? null
    : last.scored
    ? `Goal! ${pieceById(match, last.shooter)?.name ?? last.shooter} shot ${
      directionNames[last.shot]
    }.`
    : `Saved! ${pieceById(match, last.keeper)?.name ?? last.keeper} guessed ${
      directionNames[last.save]
    }.`

  return h.div.class("break", "break-penalties").attr("role", "status")
    .children(
      h.p.class("break-title").children("Penalties"),
      h.p.class("penalty-context").children(
        `After ${score.Ivory} – ${score.Ebony} in ninety minutes${
          suddenDeath ? " · Sudden death" : ""
        }`
      ),
      h.div.class("penalty-scoreline").children(
        h.div.class("penalty-team", "penalty-ivory").children(
          h.span.class("team-name").children("Ivory"),
          dots("Ivory")
        ),
        h.span.class("break-score").children(
          `${penalties.score.Ivory} – ${penalties.score.Ebony}`
        ),
        h.div.class("penalty-team", "penalty-ebony").children(
          h.span.class("team-name").children("Ebony"),
          dots("Ebony")
        )
      ),
      outcome !== null &&
        h.p.class("penalty-last").attr("aria-live", "polite").children(outcome),
      h.p.class("penalty-detail").children(instruction),
      h.div.class("penalty-choices").children(
        PenaltyDirection.literals.map((direction) =>
          h.button.key(direction).attr("type", "button")
            .class("button button-primary penalty-choice")
            .on("click", GameMessage.PickedPenaltyDirection({ direction }))
            .children(direction)
        )
      )
    )
})

/** Covers the pitch after a goal, at half-time, during penalties and at full-time. */
export const matchBreak = GameDef.fragment((h, model: GameModel) => {
  const { match } = model
  const { score, status, penalties } = match
  if (status._tag === "Playing") return null
  if (status._tag === "Penalties") return penaltiesScreen(h, model)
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
