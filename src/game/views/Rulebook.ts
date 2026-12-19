import { Kind, profiles } from "../../domain/Piece.ts"
import { GameDef, GameMessage } from "../GameDef.ts"
import { ChartLegend, PatternChart } from "./Panel.ts"
import { Figure } from "./Token.ts"

const rules: ReadonlyArray<readonly [title: string, text: string]> = [
  ["Score more goals", "The match lasts ninety minutes, and every turn uses some of them. Get the ball into the three squares behind the other King."],
  ["Five orders a turn", "A run, a kick or a tackle is one order. Each piece can run once and kick once, in either order, so a piece can run into space, receive and shoot."],
  ["Run like a chess piece", "Pieces run in their chess pattern and stop at whoever is in the way. Only the Knight leaps. Running with the ball is one square shorter."],
  ["Pass your walk, and the eight around", "A piece can pass to any square it can walk to, plus the eight squares around it. A Pawn passes like a Queen. Shots follow the piece's own lines. You can't pass back to your King."],
  ["Guard squares", "A piece guards the squares it captures on. It tackles there, and it may cut out any pass that crosses them."],
  ["One tackle a turn", "A tackle always wins the ball, and the piece that wins it can pass or shoot straight away. Whoever loses it is on the grass until after their next turn."],
  ["Promotion", "A Pawn that reaches the far line becomes a Queen for the rest of the match."]
]

const keys: ReadonlyArray<readonly [key: string, does: string]> = [
  ["Arrows, Enter", "Move the cursor and choose"],
  ["N", "Next piece with something to do"],
  ["P", "Swap between running and passing into space"],
  ["D", "Show where they can tackle"],
  ["U", "Undo, until dice are rolled"],
  ["E", "End the turn"],
  ["Esc", "Let go of the piece"]
]

export const rulebook = GameDef.fragment((h, open: boolean) =>
  h.dialog.class("rulebook").attr("aria-labelledby", "rulebook-title").modal(open)
    .on("cancel", GameMessage.ClosedRules())
    .on("close", GameMessage.ClosedRules()).children(
      open && h.div.class("rulebook-page").children(
        h.div.class("rulebook-head").children(
          h.h2.attr("id", "rulebook-title").children("How to play"),
          h.button.attr("type", "button").class("button button-primary")
            .on("click", GameMessage.ClosedRules()).children("Back to the match")
        ),
        h.div.class("rules").children(
          rules.map(([title, text]) => h.div.children(h.h3(title), h.p(text)))
        ),
        h.h3.class("rulebook-section").children("The pieces"),
        ChartLegend(h),
        h.div.class("squad").children(
          Kind.literals.map((kind) =>
            h.div.class("squad-piece").children(
              PatternChart(h, kind, "Ivory"),
              h.div(
                h.h4.class("piece-ivory").children(
                  Figure(h, kind, "Ivory"),
                  `${kind}, ${profiles[kind].role.toLowerCase()}`
                ),
                h.p(profiles[kind].summary)
              )
            )
          )
        ),
        h.h3.class("rulebook-section").children("Keys"),
        h.dl.class("keys").children(
          keys.map(([key, does]) => h.div.children(h.dt(key), h.dd(does)))
        )
      )
    )
)
