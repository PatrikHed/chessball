import { Story } from "@effect/ui/testing"
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { App, AppMessage, DrawSeed } from "../src/App.ts"
import {
  CAREER_ROUNDS,
  eligibleTargets,
  matchSeed
} from "../src/domain/Career.ts"

test("a career starts, drafts an upgrade and ends after the last round", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 1234, forCareer: true })
      )
    expect(story.model.career?.round).toBe(0)
    expect(story.model.seed).toBe(matchSeed(story.model.career!))

    for (let round = 0; round < CAREER_ROUNDS - 1; round++) {
      story.send(AppMessage.CareerFinished({ won: true, tallies: {} }))
      expect(story.model.seed).toBeNull()
      expect(story.model.career?.pending).toBe(true)
      expect(story.model.draft?.options).toHaveLength(3)
      const upgrade = story.model.draft!.options[0]!
      story.send(AppMessage.ClickedUpgrade({ upgrade }))
      const chosen = story.model.draft?.chosen
      if (chosen !== null && chosen !== undefined) {
        const id = eligibleTargets(story.model.career!.squad, chosen)[0]!.id
        story.send(AppMessage.ClickedPiece({ id }))
      }
      expect(story.model.draft?.applied).not.toBeNull()
      expect(story.model.career?.pending).toBe(false)
      story.send(AppMessage.ClickedNextMatch())
      expect(story.model.seed).not.toBeNull()
      expect(story.model.draft).toBeNull()
    }

    story.send(AppMessage.CareerFinished({ won: true, tallies: {} }))
    expect(story.model.over).toMatchObject({ won: true, cleared: CAREER_ROUNDS })
    expect(story.model.career).toBeNull()
  }))))

test("a career draft can be rerolled once per run", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 1234, forCareer: true })
      )
      .send(AppMessage.CareerFinished({ won: true, tallies: {} }))
    const offer = story.model.draft!.options
    expect(story.model.career?.rerolls).toBe(1)
    story.send(AppMessage.ClickedReroll())
    expect(story.model.career?.rerolls).toBe(0)
    expect(story.model.draft!.options).not.toEqual(offer)
    story.send(AppMessage.ClickedReroll())
    expect(story.model.career?.rerolls).toBe(0)
  }))))

test("losing in a career ends the run with the matches won", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 99, forCareer: true })
      )
      .send(AppMessage.CareerFinished({ won: false, tallies: {} }))
    expect(story.model.over).toMatchObject({ won: false, cleared: 0 })
    expect(story.model.career).toBeNull()
  }))))

test("the end of a run adds up what the squad did in every match", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const nothing = {
      goals: 0,
      assists: 0,
      passes: 0,
      tackles: 0,
      interceptions: 0,
      saves: 0
    }
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 99, forCareer: true })
      )
      .send(AppMessage.CareerFinished({
        won: true,
        tallies: {
          "Ivory/queen": { ...nothing, goals: 2 },
          "Ebony/queen": { ...nothing, goals: 1 }
        }
      }))
      .send(AppMessage.CareerFinished({
        won: false,
        tallies: { "Ivory/queen": { ...nothing, goals: 1, tackles: 1 } }
      }))
    expect(story.model.over?.tallies).toEqual({
      "Ivory/queen": { ...nothing, goals: 3, tackles: 1 }
    })
    expect(story.model.over?.squad.some(({ id }) => id === "Ivory/queen"))
      .toBe(true)
  }))))

test("picking a rival manager sets the opponent's level and can be set aside for a friend", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    expect(story.model.manager).toBe("GretaHolm")
    expect(story.model.opponent).toBe("Amateur")
    story.send(AppMessage.PickedManager({ manager: "SableQuill" }))
    expect(story.model.manager).toBe("SableQuill")
    expect(story.model.opponent).toBe("Grandmaster")
    story.send(AppMessage.PickedOpponent({ opponent: "Friend" }))
    expect(story.model.manager).toBeNull()
    expect(story.model.opponent).toBe("Friend")
    story.send(AppMessage.PickedManager({ manager: "PimOkafor" }))
    expect(story.model.manager).toBe("PimOkafor")
    expect(story.model.opponent).toBe("Amateur")
  }))))

test("a settled rivalry is added to the record against that manager", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.RivalrySettled({
      manager: "IvoKestrel",
      won: true,
      goalsFor: 3,
      goalsAgainst: 1
    })).send(AppMessage.RivalrySettled({
      manager: "IvoKestrel",
      won: false,
      goalsFor: 0,
      goalsAgainst: 1
    }))
    expect(story.model.rivalry.IvoKestrel).toMatchObject({
      wins: 1,
      losses: 1,
      goalsFor: 3,
      goalsAgainst: 2,
      last: { won: false, goalsFor: 0, goalsAgainst: 1 }
    })
  }))))
