import { Command, Head, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Random, Schema } from "effect"
import { minutesPerTurn, Pace } from "./domain/Match.ts"
import { Kind } from "./domain/Piece.ts"
import { Game } from "./game/Game.ts"
import { Opponent } from "./game/GameDef.ts"
import { Figure } from "./game/views/Token.ts"

const AppMessage = UiSchema.TaggedEnum({
  PickedOpponent: { opponent: Opponent },
  PickedPace: { pace: Pace },
  ClickedKickOff: {},
  CompletedDrawSeed: { seed: Schema.Number },
  LeftGame: {}
})

/** Every match gets its own dice. */
const DrawSeed = Command.make("DrawSeed", { args: {} }, () =>
  Random.nextIntBetween(1, 2147483647).pipe(
    Effect.map((seed) => AppMessage.CompletedDrawSeed({ seed }))
  ))

const opponents: Record<Opponent, readonly [title: string, text: string]> = {
  Amateur: ["Amateur", "Sees the obvious, misjudges the rest."],
  Professional: ["Professional", "Plans most of a turn ahead."],
  Grandmaster: ["Grandmaster", "Plays the whole turn before it starts."],
  Friend: ["A friend", "Two people, one screen."]
}

const paces: Record<Pace, string> = {
  Blitz: "Blitz",
  Rapid: "Rapid",
  Classical: "Classical"
}

const turnsEach = (pace: Pace): number =>
  Math.round(Math.ceil(45 / minutesPerTurn[pace]))

const AppDef = Html.component({
  name: "App",
  model: Schema.Struct({
    opponent: Opponent,
    pace: Pace,
    /** The dice of the match being played. `null` shows the set-up. */
    seed: Schema.NullOr(Schema.Number)
  }),
  message: AppMessage
})

const setUp = AppDef.fragment((
  h,
  model: { readonly opponent: Opponent; readonly pace: Pace }
) =>
  h.main.class("setup").children(
    h.div.class("setup-board").attr("aria-hidden", "true").children(
      Kind.literals.map((kind, index) =>
        h.div.class(
          "setup-square",
          index % 2 === 0 ? "piece-ivory" : "piece-ebony"
        ).children(Figure(h, kind, index % 2 === 0 ? "Ivory" : "Ebony"))
      )
    ),
    h.div.class("setup-form").children(
      h.h1("Chess Ball"),
      h.p.class("setup-lead").children(
        "Football on a chessboard. Seven pieces a side run, pass and shoot along their own lines, and you command them one turn at a time."
      ),
      h.fieldset.children(
        h.legend("Who plays Ebony?"),
        h.div.class("choices").children(
          Opponent.literals.map((opponent) =>
            h.label.class("choice").children(
              h.input.attrs({ type: "radio", name: "opponent", value: opponent })
                .checked(model.opponent === opponent)
                .on("change", AppMessage.PickedOpponent({ opponent })),
              h.span.class("choice-title").children(opponents[opponent][0]),
              h.span.class("choice-text").children(opponents[opponent][1])
            )
          )
        )
      ),
      h.fieldset.children(
        h.legend("Time control"),
        h.div.class("choices choices-pace").children(
          Pace.literals.map((pace) =>
            h.label.class("choice").children(
              h.input.attrs({ type: "radio", name: "pace", value: pace })
                .checked(model.pace === pace)
                .on("change", AppMessage.PickedPace({ pace })),
              h.span.class("choice-title").children(paces[pace]),
              h.span.class("choice-text").children(
                `${turnsEach(pace)} turns each`
              )
            )
          )
        )
      ),
      h.button.attr("type", "button").class("button button-primary button-large")
        .on("click", AppMessage.ClickedKickOff()).children("Kick off")
    )
  )
)

export const App = AppDef.make({
  init: () => ({ opponent: "Amateur", pace: "Rapid", seed: null }),

  update: {
    PickedOpponent: ($, { opponent }) => $.evolve({ opponent }),
    PickedPace: ($, { pace }) => $.evolve({ pace }),
    ClickedKickOff: ($) => $.run(DrawSeed.make({})),
    CompletedDrawSeed: ($, { seed }) => $.evolve({ seed }),
    LeftGame: ($) => $.evolve({ seed: null })
  },

  head: () => [Head.title("Chess Ball")],

  view: (h, model) =>
    h.div.class("app").children(
      model.seed === null ? setUp(h, model) : Game(h, {
        key: String(model.seed),
        props: {
          opponent: model.opponent,
          pace: model.pace,
          seed: model.seed
        },
        onEmit: { Left: () => AppMessage.LeftGame() }
      })
    )
})
