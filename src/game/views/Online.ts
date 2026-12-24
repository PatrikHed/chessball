import { AWAY_SECONDS, TURN_SECONDS } from "../../online/Protocol.ts"
import { GameDef, GameMessage, type GameModel } from "../GameDef.ts"
import { inviteLink } from "../invite.ts"

const clockText = (until: number, now: number): string => {
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

/** The seconds left of the turn, under the match clock. */
export const turnClock = GameDef.fragment((h, { online }: GameModel) => {
  if (online === null || online.deadline === null || !online.connected) return null
  return h.span.class(
    "turn-clock",
    online.deadline - online.now <= 10_000 && "is-low"
  ).attrs({ role: "timer", title: `${TURN_SECONDS} seconds a turn` })
    .children(clockText(online.deadline, online.now))
})

/** Says over the pitch that somebody's connection is down. */
export const connectionNotice = GameDef.fragment((h, { online }: GameModel) => {
  if (
    online === null || online.refused !== null || online.status === null ||
    online.status.phase !== "Playing"
  ) return null
  const [text, until] = !online.connected
    ? ["Connection lost. Reconnecting…", null]
    : online.awayUntil !== null
    ? ["Your opponent lost their connection.", online.awayUntil]
    : [null, null]
  return text === null ? null : h.p.class("connection-notice")
    .attr("role", "status").children(
      text,
      // Not read out every second.
      until !== null &&
        h.span.attr("aria-hidden", "true").children(
          ` They have ${clockText(until, online.now)} to return.`
        )
    )
})

/** The way on from a match that is over: again, or away. */
export const rematchActions = GameDef.fragment((h, { online }: GameModel) => {
  const status = online?.status ?? null
  if (online === null || status === null) return null
  const { opponentHere, opponentWantsRematch, wantsRematch } = status
  return h.div.class("break-rematch").children(
    h.p.class("break-detail").attr("role", "status").children(
      !online.connected
        ? "Connection lost. Reconnecting…"
        : !opponentHere
        ? "Your opponent has left."
        : wantsRematch
        ? "Waiting for your opponent to accept."
        : opponentWantsRematch
        ? "Your opponent wants a rematch."
        : ""
    ),
    h.div.class("break-actions").children(
      h.button.attr("type", "button").class("button button-quiet")
        .on("click", GameMessage.ClickedLeave()).children("Leave"),
      h.button.attr("type", "button").class("button button-primary")
        .disabled(!online.connected || !opponentHere || wantsRematch)
        .on("click", GameMessage.RequestedRestart()).children(
          opponentWantsRematch && !wantsRematch ? "Accept rematch" : "Rematch"
        )
    )
  )
})

const refusals = {
  Outdated: [
    "New version",
    "The game has been updated. Reload the page to go on."
  ],
  Replaced: [
    "Open elsewhere",
    "You are playing this match in another tab. Reload to play it here instead."
  ],
  Gone: ["Match closed", "This match is no longer there."]
} as const

/** Covers the pitch while an online match can't be played, whatever the board says. */
export const onlineBreak = GameDef.fragment((h, model: GameModel) => {
  const { online } = model
  if (online === null) return null
  const { refused, side, status } = online
  const cover = (title: string) =>
    h.div.class("break", "break-online").children(
      h.p.class("break-title").children(title)
    )
  const leave = (label: string) =>
    h.button.attr("type", "button").class("button button-quiet")
      .on("click", GameMessage.ClickedLeave()).children(label)

  if (refused !== null) {
    const [title, text] = refusals[refused]
    return cover(title).attr("role", "status").children(
      h.p(text),
      h.div.class("break-actions").children(
        refused === "Gone"
          ? leave("Back to set-up")
          : h.button.attr("type", "button").class("button button-primary")
            .on("click", GameMessage.ClickedReload()).children("Reload")
      )
    )
  }
  if (status === null) {
    return cover("Connecting…").attr("role", "status").children(
      h.div.class("break-actions").children(leave("Cancel"))
    )
  }
  if (status.phase === "Waiting") {
    const link = inviteLink(online.code)
    return status.joined
      ? cover("Almost there").attr("role", "status").children(
        h.p("Waiting for your friend to come back to the page."),
        h.div.class("break-actions").children(leave("Cancel"))
      )
      : cover("Invite a friend").children(
        h.p(
          `Send this link. The match starts when they join, and you kick off as ${side}.`
        ),
        h.div.class("invite").children(
          h.input.class("invite-link").attrs({
            type: "text",
            readonly: "",
            value: link,
            "aria-label": "Invitation link"
          }),
          h.button.attr("type", "button").class("button button-primary")
            .on("click", GameMessage.ClickedCopyLink())
            .children(online.copied ? "Copied" : "Copy link")
        ),
        h.p.class("break-detail").children(
          `You each get ${TURN_SECONDS} seconds a turn, and ${
            AWAY_SECONDS / 60
          } minutes to come back if you lose your connection.`
        ),
        h.div.class("break-actions").children(leave("Cancel"))
      )
  }
  if (online.leaving && status.phase === "Playing") {
    return cover("Resign?").attr("role", "alertdialog").children(
      h.p("Leaving now loses the match."),
      h.div.class("break-actions").children(
        h.button.attr("type", "button").class("button button-quiet")
          .on("click", GameMessage.ClickedResign()).children("Resign"),
        h.button.attr("type", "button").class("button button-primary")
          .on("click", GameMessage.ClickedPlayOn()).children("Play on")
      )
    )
  }
  if (
    status.phase === "Over" && status.result !== null &&
    status.result.reason !== "Played"
  ) {
    const { reason, winner } = status.result
    const won = winner === side
    return cover(winner === null ? "Abandoned" : won ? "You win" : "You lose")
      .attr("role", "status").children(
        h.p(
          winner === null
            ? "Both of you left the match."
            : reason === "Resigned"
            ? won ? "Your opponent resigned." : "You resigned."
            : won
            ? "Your opponent didn't come back in time."
            : "You were away for too long."
        ),
        rematchActions(h, model)
      )
  }
  return null
})
