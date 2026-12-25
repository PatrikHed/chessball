import { Component } from "@effect/ui"
import { HtmlCommand } from "@effect/ui/html"
import { Story } from "@effect/ui/testing"
import { expect, test } from "bun:test"
import { Effect, type Scope } from "effect"
import { managerOf } from "../src/domain/Managers.ts"
import { matchWinner, Status } from "../src/domain/Match.ts"
import { carrierOf, MatchEvent, pieceById, Step } from "../src/domain/Rules.ts"
import { lineUp, type Piece } from "../src/domain/Piece.ts"
import { GameNoDeps } from "../src/game/Game.ts"
import {
  GameEvents,
  GameMessage,
  MoveRoute,
  type Opponent
} from "../src/game/GameDef.ts"
import { selectedPiece } from "../src/game/state.ts"
import { targetsFor } from "../src/game/targets.ts"
import { WatchKick } from "../src/game/penalty.ts"
import { ChooseRivalOrder } from "../src/game/RivalPlayer.ts"
import { type Cue, cuesFor, PlaySounds, StopSounds } from "../src/game/sounds.ts"
import { advance, startGame } from "../src/game/state.ts"
import { routeSlug } from "../src/game/views/Effects.ts"

const click = (x: number, y: number) => GameMessage.ClickedTile({ tile: { x, y } })
const hover = (x: number, y: number) => GameMessage.HoveredTile({ tile: { x, y } })

const begin = (opponent: Opponent) =>
  Story.make(GameNoDeps, { opponent, pace: "Rapid", seed: 5, muted: true }).pipe(
    // The pitch takes the keyboard as the match starts.
    Effect.map((story) =>
      story.resolve(HtmlCommand.Focus, { found: true })
    )
  )

const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(effect))

test("selecting a piece and clicking a square runs there, and undo takes it back", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(7, 5))
    expect(story.model.selected).toBe("Ivory/striker")
    story.send(click(7, 6))
    expect(pieceById(story.model.match, "Ivory/striker")?.tile).toEqual({ x: 7, y: 6 })
    expect(story.model.match.orders).toBe(4)
    expect(story.model.action).toMatchObject({
      kind: "Move",
      by: "Ivory/striker",
      from: { x: 7, y: 5 },
      to: { x: 7, y: 6 },
      outcome: "Done"
    })
    story.send(GameMessage.RequestedUndo())
    expect(pieceById(story.model.match, "Ivory/striker")?.tile).toEqual({ x: 7, y: 5 })
    expect(story.model.match.orders).toBe(5)
    expect(story.model.action).toBeNull()
  })))

/** Ivory's striker plays it into space past a Knight who may cut it out. */
const riskyPass = click(7, 3)

test("a risky square shows its odds on the first tap and plays on the second", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(7, 5)).send(GameMessage.PickedAim({ aim: "Pass" })).send(riskyPass)
    expect(story.model.match.orders).toBe(5)
    expect(story.model.cursor).toEqual({ x: 7, y: 3 })
    story.send(riskyPass)
    expect(story.model.match.orders).toBe(4)
    expect(story.model.action).toMatchObject({
      kind: "Pass",
      by: "Ivory/striker",
      from: { x: 7, y: 5 }
    })
    // Dice were rolled, so there is no way back.
    expect(story.model.past).toEqual([])
  })))

test("a mouse has hovered already, so one click is enough", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(7, 5)).send(GameMessage.PickedAim({ aim: "Pass" }))
      .send(hover(7, 3)).send(riskyPass)
    expect(story.model.match.orders).toBe(4)
  })))

const press = (x: number, y: number) => GameMessage.PressedTile({ tile: { x, y } })
const release = (x: number, y: number) =>
  GameMessage.ReleasedOnTile({ tile: { x, y } })

test("dragging a piece to a square runs there without replaying the run", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(press(7, 5))
    // Until it leaves its square, this may still be a click.
    expect(story.model.selected).toBeNull()
    story.send(hover(7, 6))
    expect(story.model.selected).toBe("Ivory/striker")
    story.send(release(7, 6))
    expect(pieceById(story.model.match, "Ivory/striker")?.tile).toEqual({ x: 7, y: 6 })
    expect(story.model.dragging).toBeNull()
    expect(story.model.action).toMatchObject({ kind: "Move", dragged: true })
    story.send(GameMessage.RequestedUndo())
    expect(pieceById(story.model.match, "Ivory/striker")?.tile).toEqual({ x: 7, y: 5 })
  })))

test("dragging onto a risky square passes there at once, keeping the chosen aim", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(7, 5)).send(GameMessage.PickedAim({ aim: "Pass" }))
      .send(press(7, 5)).send(hover(7, 3)).send(release(7, 3))
    expect(story.model.match.orders).toBe(4)
    expect(story.model.action).toMatchObject({ kind: "Pass", by: "Ivory/striker" })
  })))

test("a piece dropped where it can't go stays selected on its own square", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(press(7, 5)).send(hover(0, 0)).send(release(0, 0))
    expect(story.model).toMatchObject({ dragging: null, selected: "Ivory/striker" })
    expect(story.model.match.orders).toBe(5)
    story.send(press(7, 5)).send(hover(7, 6)).send(GameMessage.CancelledDrag())
      .send(release(7, 6))
    expect(story.model.match.orders).toBe(5)
  })))

test("a press and release on one square leaves the choice to the click", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(press(7, 5)).send(release(7, 5)).send(click(7, 5))
    expect(story.model).toMatchObject({ dragging: null, selected: "Ivory/striker" })
  })))

test("only the pieces with something to do can be dragged", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Professional")
    story.send(press(9, 5))
    expect(story.model.dragging).toBeNull()
    story.send(GameMessage.RequestedEndTurn()).keepPending(ChooseRivalOrder)
      .send(press(7, 5))
    expect(story.model.dragging).toBeNull()
    story.send(press(9, 5))
    expect(story.model.dragging).toBeNull()
    story.resolve(
      ChooseRivalOrder,
      GameMessage.ChoseRivalOrder({ step: Step.EndTurn() })
    )
  })))

test("clicking an opponent inspects its danger, and clicking elsewhere clears it", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(click(9, 5))
    expect(story.model.selected).toBeNull()
    expect(story.model.inspected).toBe("Ebony/striker")
    story.send(click(9, 5))
    expect(story.model.inspected).toBeNull()
    story.send(click(9, 5)).send(click(7, 5))
    expect(story.model.selected).toBe("Ivory/striker")
    expect(story.model.inspected).toBeNull()
    story.send(click(9, 5))
    expect(story.model.selected).toBeNull()
    expect(story.model.inspected).toBe("Ebony/striker")
    story.send(GameMessage.PressedEscape())
    expect(story.model.inspected).toBeNull()
  })))

test("clicking a tackle target tackles instead of inspecting it", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    story.send(GameMessage.RequestedEndTurn()).send(click(10, 8))
      .send(click(9, 6)).send(click(7, 5))
    expect(story.model.action).toMatchObject({
      kind: "Tackle",
      by: "Ebony/knight-l"
    })
    expect(story.model.inspected).toBeNull()
  })))

test("a tackle is certain, so it takes one tap and can be undone", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    // Ebony's Knight leaps within reach of the ball.
    story.send(GameMessage.RequestedEndTurn()).send(click(10, 8)).send(click(9, 6))
      .send(click(7, 5))
    expect(carrierOf(story.model.match)?.id).toBe("Ebony/knight-l")
    expect(story.model.headline).not.toBeNull()
    expect(story.model.action).toMatchObject({
      kind: "Tackle",
      by: "Ebony/knight-l",
      outcome: "Stole"
    })
    // It stays selected, with its passes on offer.
    expect(story.model.selected).toBe("Ebony/knight-l")
    expect([...targetsFor(story.model.match, selectedPiece(story.model)!, "Run").values()]
      .some(({ kind }) => kind === "pass")).toBe(true)
    story.send(GameMessage.RequestedUndo())
    expect(carrierOf(story.model.match)?.id).toBe("Ivory/striker")
  })))

test("a career match carries extra orders and lets a substitution swap two pieces", () =>
  run(Effect.gen(function*() {
    const story = yield* Story.make(GameNoDeps, {
      opponent: "Friend",
      pace: "Rapid",
      seed: 5,
      muted: true,
      career: {
        round: 0,
        rounds: 5,
        squad: lineUp("Ivory"),
        orders: 1,
        substitution: true,
        opponentSquad: lineUp("Ebony"),
        opponentOrders: 0
      }
    }).pipe(
      Effect.map((story) => story.resolve(HtmlCommand.Focus, { found: true }))
    )
    expect(story.model.match.orders).toBe(6)
    expect(story.model.match.orderLimits.Ivory).toBe(6)
    story.send(GameMessage.RequestedSubstitute())
    expect(story.model.substituting).toBe(true)
    story.send(click(7, 5))
    expect(story.model.substituteFirst).toBe("Ivory/striker")
    story.send(click(4, 5))
    expect(pieceById(story.model.match, "Ivory/striker")?.tile)
      .toEqual({ x: 4, y: 5 })
    expect(pieceById(story.model.match, "Ivory/queen")?.tile)
      .toEqual({ x: 7, y: 5 })
    expect(story.model.match.substitutionsLeft.Ivory).toBe(0)
    expect(story.model.substituting).toBe(false)
  })))

test("the rival is asked on its turn, and its orders are played until it ends it", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Professional")
    story.send(GameMessage.RequestedEndTurn())
    expect(story.model.match.side).toBe("Ebony")
    // Clicks don't move its pieces meanwhile.
    story.keepPending(ChooseRivalOrder).send(click(9, 5))
    expect(story.model.selected).toBeNull()
    story.resolve(
      ChooseRivalOrder,
      GameMessage.ChoseRivalOrder({
        step: Step.Move({ id: "Ebony/queen", to: { x: 10, y: 6 } })
      })
    ).resolve(
      ChooseRivalOrder,
      GameMessage.ChoseRivalOrder({ step: Step.EndTurn() })
    )
    expect(story.model.match).toMatchObject({ side: "Ivory", turn: 2 })
    expect(pieceById(story.model.match, "Ebony/queen")?.tile).toEqual({ x: 10, y: 6 })
  })))

const careerStory = (
  abilities: (piece: Piece) => Piece["abilities"] = () => []
) =>
  Story.make(GameNoDeps, {
    opponent: "Friend",
    pace: "Rapid",
    seed: 5,
    muted: true,
    career: {
      round: 0,
      rounds: 5,
      squad: lineUp("Ivory").map((piece) =>
        piece.id === "Ivory/striker"
          ? { ...piece, abilities: abilities(piece) }
          : piece
      ),
      orders: 0,
      substitution: false,
      opponentSquad: lineUp("Ebony"),
      opponentOrders: 0
    }
  }).pipe(
    Effect.map((story) => story.resolve(HtmlCommand.Focus, { found: true }))
  )

test("a side-step run keeps its bonus route for the animation", () =>
  run(Effect.gen(function*() {
    const story = yield* careerStory(() => ["SideStep"])
    story.send(click(7, 5)).send(click(8, 6))
    expect(story.model.action).toMatchObject({
      kind: "Move",
      route: "SideStep",
      via: { x: 7, y: 6 },
      from: { x: 7, y: 5 },
      to: { x: 8, y: 6 }
    })
  })))

// These runs turn the plain slide off, so without their own rules they teleport.
test("every bonus route has its animations in the stylesheet", async () => {
  const styles = await Bun.file(
    new URL("../src/styles.css", import.meta.url)
  ).text()
  const missing = MoveRoute.literals.filter((route) => route !== "Run")
    .map(routeSlug)
    .flatMap((slug) => [
      `.piece-motion.motion-${slug} {`,
      `.ball.is-staged.stage-${slug} .ball-skin {`,
      `.fx-trail-${slug} {`
    ])
    .filter((rule) => !styles.includes(rule))
  expect(missing).toEqual([])
})

test("a second run with extra action is marked as the extra hop", () =>
  run(Effect.gen(function*() {
    const story = yield* careerStory(() => ["ExtraAction"])
    story.send(click(7, 5)).send(click(8, 5))
    expect(story.model.action?.traits).not.toContain("ExtraAction")
    story.send(click(8, 4))
    expect(story.model.action).toMatchObject({
      kind: "Move",
      route: "Run",
      traits: ["ExtraAction"]
    })
  })))

test("a level match reaches penalties and a chosen direction takes a kick", () =>
  run(Effect.gen(function*() {
    const story = yield* begin("Friend")
    for (let step = 0; step < 80; step++) {
      if (story.model.match.status._tag === "Penalties") break
      if (story.model.match.status._tag === "Playing") {
        story.send(GameMessage.RequestedEndTurn())
      } else {
        story.send(GameMessage.RequestedRestart())
          .resolve(HtmlCommand.Focus, { found: true })
      }
    }
    expect(story.model.match.status._tag).toBe("Penalties")
    expect(story.model.match.penalties.kicks).toHaveLength(0)
    story.send(
      GameMessage.PickedPenaltyDirection({ direction: "Left" })
    )
    // The kick is watched first. A second pick waits its turn.
    const watched = story.model.kick
    expect(watched?.result).toMatchObject({ side: "Ivory", shot: "Left" })
    expect(story.model.match.penalties.kicks).toHaveLength(0)
    story.keepPending(WatchKick)
      .send(GameMessage.PickedPenaltyDirection({ direction: "Right" }))
    expect(story.model.kick).toEqual(watched)
    story.resolve(WatchKick, GameMessage.KickSettled())
    expect(story.model.kick).toBeNull()
    expect(story.model.match.penalties.kicks).toEqual([watched!.result])
    expect(story.model.match.penalties.kicks[0]).toMatchObject({
      side: "Ivory",
      shot: "Left"
    })
    expect(story.model.match.side).toBe("Ebony")
  })))

const heard = (cues: ReadonlyArray<Cue>) => cues.map(({ sound }) => sound)

test("orders are heard unless the sound is off", () =>
  run(Effect.gen(function*() {
    const story = yield* Story.make(GameNoDeps, {
      opponent: "Friend",
      pace: "Rapid",
      seed: 5,
      muted: false
    })
    const expectSounds = (cues: ReadonlyArray<Cue>) =>
      story.expectExact(PlaySounds.make({ cues }))
        .resolve(PlaySounds, Component.noop)
    story.resolve(HtmlCommand.Focus, { found: true })
    expectSounds([{ sound: "Whistle", at: 0 }])
    story.send(click(7, 5))
    expectSounds([{ sound: "Select", at: 0 }])
    story.send(click(7, 6))
    expectSounds([{ sound: "Step", at: 200 }])
    story.send(GameMessage.ToggledSound())
      .emitted(GameEvents.ToggledSound())
      .resolve(StopSounds, Component.noop)
      .props({ opponent: "Friend", pace: "Rapid", seed: 5, muted: true })
      .send(GameMessage.RequestedEndTurn())
    expect(story.model.match.side).toBe("Ebony")
  })))

test("a shot ends in a cheer, a groan or a thud, matching what happened", () => {
  const base = startGame({ seed: 1, pace: "Rapid" })
  const shoot = Step.Shoot({ id: "Ivory/striker", target: { x: 15, y: 5 } })
  const endings = new Map<string, ReadonlyArray<string>>()
  for (let seed = 1; seed < 200; seed++) {
    const start = {
      ...base,
      match: {
        ...base.match,
        seed,
        pieces: base.match.pieces.map((piece) =>
          piece.id === "Ivory/striker"
            ? { ...piece, tile: { x: 12, y: 5 } }
            : piece
        )
      }
    }
    const { events, model } = advance(start, shoot)
    const cues = cuesFor({
      step: shoot,
      events,
      action: model.action,
      match: model.match,
      opponent: "Friend"
    })
    endings.set(model.action!.outcome, heard(cues))
  }
  expect(endings.get("Scored")).toEqual(["Shot", "Net", "Cheer", "Horn"])
  expect(endings.get("Missed")).toEqual(["Shot", "Groan"])
  expect(endings.get("Saved")).toEqual(["Shot", "Thud", "Groan"])
})

test("the final whistle is followed by the result, from the player's side", () => {
  const { match } = startGame({ seed: 1, pace: "Rapid" })
  const step = Step.Penalty({ shot: "Left", save: null })
  const ending = (winner: "Ivory" | "Ebony", opponent: Opponent) =>
    heard(cuesFor({
      step,
      events: [MatchEvent.PenaltiesDecided({ side: winner })],
      action: null,
      match: {
        ...match,
        status: Status.FullTime(),
        penalties: { ...match.penalties, winner }
      },
      opponent
    }))
  expect(ending("Ivory", "Amateur")).toEqual(["FullTime", "Win"])
  expect(ending("Ebony", "Amateur")).toEqual(["FullTime", "Lose"])
  expect(ending("Ebony", "Friend")).toEqual(["FullTime", "Win"])
})

test("a named rival opens with a scouting report and takes the field once dismissed", () =>
  run(Effect.gen(function*() {
    const story = yield* Story.make(GameNoDeps, {
      opponent: "Professional",
      pace: "Rapid",
      seed: 5,
      muted: true,
      manager: "IvoKestrel"
    }).pipe(
      Effect.map((story) => story.resolve(HtmlCommand.Focus, { found: true }))
    )
    expect(story.model.briefing).toBe(true)
    story.send(click(7, 5))
    expect(story.model.selected).toBeNull()
    story.send(GameMessage.RequestedEndTurn())
    expect(story.model.match.turn).toBe(0)
    story.send(GameMessage.DismissedBriefing())
    expect(story.model.briefing).toBe(false)
    story.send(click(7, 5))
    expect(story.model.selected).toBe("Ivory/striker")
    story.send(GameMessage.RequestedEndTurn()).keepPending(ChooseRivalOrder)
      .resolve(
        ChooseRivalOrder,
        GameMessage.ChoseRivalOrder({ step: Step.EndTurn() })
      )
    expect(story.model.match).toMatchObject({ side: "Ivory", turn: 2 })
  })))

test("the rival manager speaks in the commentary without stealing the headline", () => {
  const base = startGame({ seed: 1, pace: "Blitz", briefing: false })
  const manager = managerOf("PimOkafor")
  const half = advance({
    ...base,
    match: { ...base.match, minute: 40 }
  }, Step.EndTurn(), manager.id)
  expect(half.model.match.status._tag).toBe("HalfTime")
  expect(half.model.log[0]).toMatchObject({
    tone: "rival",
    side: "Ebony",
    text: manager.lines.HalfTimeLevel
  })
  expect(half.model.headline?.text).toBe("Half-time.")

  let goal: ReturnType<typeof startGame> | undefined
  for (let seed = 1; seed < 300 && goal === undefined; seed++) {
    const start = {
      ...base,
      match: {
        ...base.match,
        seed,
        pieces: base.match.pieces.map((piece) =>
          piece.id === "Ivory/striker"
            ? { ...piece, tile: { x: 12, y: 5 } }
            : piece
        )
      }
    }
    const { model } = advance(
      start,
      Step.Shoot({ id: "Ivory/striker", target: { x: 15, y: 5 } }),
      manager.id
    )
    if (model.action?.outcome === "Scored") goal = model
  }
  expect(goal?.log[0]).toMatchObject({
    tone: "rival",
    text: manager.lines.GoalAgainst
  })
  expect(goal?.log[1]?.tone).toBe("goal")
  expect(goal?.headline?.tone).toBe("goal")

  const plain = advance({
    ...base,
    match: { ...base.match, minute: 40 }
  }, Step.EndTurn())
  expect(plain.model.log.some(({ tone }) => tone === "rival")).toBe(false)
})

test("a managed match settles the rivalry once at the final whistle", () =>
  run(Effect.gen(function*() {
    const story = yield* Story.make(GameNoDeps, {
      opponent: "Amateur",
      pace: "Blitz",
      seed: 5,
      muted: true,
      manager: "GretaHolm",
      record: {
        wins: 1,
        losses: 0,
        goalsFor: 1,
        goalsAgainst: 0,
        last: { won: true, goalsFor: 1, goalsAgainst: 0 }
      }
    }).pipe(
      Effect.map((story) => story.resolve(HtmlCommand.Focus, { found: true }))
    )
    story.send(GameMessage.DismissedBriefing())
    for (
      let turns = 0;
      story.model.match.status._tag !== "Penalties" && turns < 80;
      turns++
    ) {
      if (story.model.match.status._tag === "Playing") {
        if (story.model.match.side === "Ivory") {
          story.send(GameMessage.RequestedEndTurn())
          if (story.model.match.status._tag === "Playing") {
            story.keepPending(ChooseRivalOrder).resolve(
              ChooseRivalOrder,
              GameMessage.ChoseRivalOrder({ step: Step.EndTurn() })
            )
          }
        } else {
          story.keepPending(ChooseRivalOrder).resolve(
            ChooseRivalOrder,
            GameMessage.ChoseRivalOrder({ step: Step.EndTurn() })
          )
        }
      } else {
        story.send(GameMessage.RequestedRestart())
          .resolve(HtmlCommand.Focus, { found: true })
      }
    }
    expect(story.model.match.status._tag).toBe("Penalties")
    expect(
      story.model.log.some(({ tone, text }) =>
        tone === "rival" && text === managerOf("GretaHolm").lines.FullTimeLevel
      )
    ).toBe(true)

    for (
      let kicks = 0;
      story.model.match.status._tag === "Penalties" && kicks < 80;
      kicks++
    ) {
      const direction = story.model.match.side === "Ivory"
        ? "Left" as const
        : "Right" as const
      story.send(GameMessage.PickedPenaltyDirection({ direction }))
        .keepPending(WatchKick)
        .resolve(WatchKick, GameMessage.KickSettled())
    }
    expect(story.model.match.status._tag).toBe("FullTime")
    expect(story.model.match.score).toEqual({ Ivory: 0, Ebony: 0 })
    const won = matchWinner(story.model.match) === "Ivory"
    const manager = managerOf("GretaHolm")
    expect(
      story.model.log.some(({ text }) =>
        text === (won ? manager.lines.ShootoutLost : manager.lines.ShootoutWon)
      )
    ).toBe(true)
    story.emitted(GameEvents.RivalrySettled({
      manager: "GretaHolm",
      won,
      goalsFor: 0,
      goalsAgainst: 0
    }))
  })))
