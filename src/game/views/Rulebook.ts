import {
  abilityNames,
  abilityTexts,
  CAREER_ROUNDS,
  RangeName,
  rangeNames
} from "../../domain/Career.ts"
import { Ability, Kind, profiles } from "../../domain/Piece.ts"
import { GameDef, GameMessage } from "../GameDef.ts"
import {
  abilityIconName,
  Glyph,
  rangeIconName,
  type IconName
} from "./Icons.ts"
import { ChartLegend, PatternChart } from "./Panel.ts"
import { Figure } from "./Token.ts"

const rules: ReadonlyArray<readonly [title: string, text: string]> = [
  ["Score more goals", "The match lasts ninety minutes, and every turn uses some of them. Get the ball into the three squares behind the other King."],
  ["Five orders a turn", "A run, a kick or a tackle is one order. Each piece can run once and kick once, in either order, so a piece can run into space, receive and shoot."],
  ["Run like a chess piece", "Pieces run in their chess pattern and stop at whoever is in the way. Only the Knight leaps. Running with the ball is one square shorter."],
  ["Pass your walk, and the eight around", "A piece can pass to any square it can walk to, plus the eight squares around it. A Pawn passes like a Queen. Shots follow the piece's own lines. You can't pass back to your King."],
  ["Guard squares", "A piece guards the squares it captures on. It tackles there, and it may cut out any pass that crosses them."],
  ["One tackle a turn", "A tackle always wins the ball, and the piece that wins it can pass or shoot straight away. Whoever loses it is on the grass until after their next turn."],
  ["Promotion", "A Pawn that reaches the far line becomes a Queen for the rest of the match."],
  ["Keeper clearance", "A King holding the ball can clear it to a random empty square within two squares of the halfway line. Long passer replaces this with an aimed pass to a chosen square in that band, which opponents can cut out."],
  ["Penalties", "If the match is level after ninety minutes, a shootout decides it. The shooter and the keeper each pick left, center or right. If they pick the same, the keeper saves; otherwise it is a goal. Five kicks each, then sudden death."],
  ["Career upgrades", `In a career you play ${CAREER_ROUNDS} matches against rising opposition, one named rival manager per round. Every manager has a style of their own, and from round two each brings a signature upgrade on top of one random upgrade for every stage you have cleared. Before each match you meet them at the touchline: read their scouting report, then make one touchline decision with a concrete effect on the next match or your next draft. Win a match to draft one upgrade for a piece or the squad, and reroll your draft (one reroll per run to start). A loss ends the run; level matches are settled on penalties. Replacing a piece keeps its special abilities; merging gives it both pieces' moves. Completed runs and your record against every manager stay in the club ledger.`]
]

const keys: ReadonlyArray<readonly [key: string, does: string]> = [
  ["Click or drag", "Send a piece to a square"],
  ["Click an opponent", "See where that piece can tackle after a run"],
  ["Arrows, Enter", "Move the cursor and choose"],
  ["N", "Next piece with something to do"],
  ["P", "Swap between running and passing into space"],
  ["U", "Undo, until dice are rolled"],
  ["E", "End the turn"],
  ["M", "Turn sound on or off"],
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
        h.h3.class("rulebook-section").children("Upgrades"),
        h.dl.class("keys upgrades-key").children(
          Ability.literals.map((ability) =>
            h.div.children(
              h.dt(
                h.span.class("trait-icon").children(
                  Glyph(h, abilityIconName(ability))
                ),
                abilityNames[ability]
              ),
              h.dd(abilityTexts[ability])
            )
          ),
          RangeName.literals.map((range) =>
            h.div.children(
              h.dt(
                h.span.class("trait-icon").children(
                  Glyph(h, rangeIconName(range))
                ),
                `Extra ${rangeNames[range]}`
              ),
              h.dd("One square more of that range.")
            )
          ),
          ...([
            ["pawnPlus", "Extra pawn", "Add a Pawn to your squad."],
            ["replace", "Replace", "Replace a piece with a random piece or a chosen kind."],
            ["merge", "Merge", "Merge two pieces' moves and take their better stats."],
            ["cannonShot", "Cannon shot", "Shots reach two squares further."],
            ["extraOrder", "Extra order", "Your side gets one extra order every turn."],
            ["substitution", "Substitution", "Swap two of your pieces' positions once each match."],
            ["promotionPath", "Promotion path", "A Pawn starts closer to the far line."],
            ["reroll", "Reroll", "Redraw the upgrade draft once per run."]
          ] as ReadonlyArray<readonly [IconName, string, string]>).map(
            ([icon, title, text]) =>
              h.div.children(
                h.dt(
                  h.span.class("trait-icon").children(Glyph(h, icon)),
                  title
                ),
                h.dd(text)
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
