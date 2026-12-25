import { Story } from "@effect/ui/testing"
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { App, AppMessage, DrawSeed } from "../src/App.ts"
import {
  CAREER_ROUNDS,
  eligibleTargets,
  matchSeed
} from "../src/domain/Career.ts"
import { managerFor } from "../src/domain/Managers.ts"
import { talkFor } from "../src/domain/Talk.ts"

test("a career starts, briefs, drafts an upgrade and ends after the last round", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 1234, forCareer: true })
      )
    expect(story.model.career?.round).toBe(0)
    expect(story.model.seed).toBeNull()
    expect(story.model.touchline).toBe(true)
    story.send(AppMessage.ClickedKickOffMatch())
    expect(story.model.seed).toBeNull()
    const talk = talkFor(story.model.career!)
    story.send(AppMessage.ClickedTalk({ option: talk.options[0]!.id }))
    expect(story.model.career?.talk).toBe(talk.options[0]!.id)
    story.send(AppMessage.ClickedTalk({ option: talk.options[1]!.id }))
    expect(story.model.career?.talk).toBe(talk.options[0]!.id)
    story.send(AppMessage.ClickedKickOffMatch())
    expect(story.model.touchline).toBe(false)
    expect(story.model.seed).toBe(matchSeed(story.model.career!))

    for (let round = 0; round < CAREER_ROUNDS - 1; round++) {
      story.send(AppMessage.CareerFinished({ won: true, tallies: {} }))
      expect(story.model.seed).toBeNull()
      expect(story.model.career?.pending).toBe(true)
      expect(story.model.draft?.options).toHaveLength(
        story.model.career?.extraDraft ? 4 : 3
      )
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
      expect(story.model.seed).toBeNull()
      expect(story.model.draft).toBeNull()
      expect(story.model.touchline).toBe(true)
      const next = talkFor(story.model.career!)
      story.send(AppMessage.ClickedTalk({ option: next.options[0]!.id }))
      story.send(AppMessage.ClickedKickOffMatch())
      expect(story.model.seed).not.toBeNull()
    }

    const finalSeed = story.model.career!.seed
    const finalManager = managerFor(finalSeed, CAREER_ROUNDS - 1).id
    story.send(AppMessage.RivalrySettled({
      manager: finalManager,
      won: true,
      goalsFor: 2,
      goalsAgainst: 1
    }))
    story.send(AppMessage.CareerFinished({ won: true, tallies: {} }))
    expect(story.model.over).toMatchObject({ won: true, cleared: CAREER_ROUNDS })
    expect(story.model.career).toBeNull()
    expect(story.model.touchline).toBe(false)
    expect(story.model.ledger.runs[0]).toMatchObject({
      seed: finalSeed,
      champion: true,
      cleared: CAREER_ROUNDS
    })
    expect(story.model.ledger.rivals[finalManager]).toMatchObject({
      wins: 1,
      losses: 0
    })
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

test("a touchline bargain lasts one match and its permanent half stays", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 22, forCareer: true })
      )
    const talk = talkFor(story.model.career!)
    expect(talk.id).toBe("longgame")
    story.send(AppMessage.ClickedTalk({ option: "longgame-buy" }))
    expect(story.model.career).toMatchObject({
      orders: 1,
      bonusOrders: -2,
      talk: "longgame-buy"
    })
    story.send(AppMessage.ClickedKickOffMatch())
    expect(story.model.seed).not.toBeNull()
    story.send(AppMessage.CareerFinished({ won: true, tallies: {} }))
    expect(story.model.career).toMatchObject({
      orders: 1,
      bonusOrders: 0,
      talk: null,
      blocked: false,
      bonusSubstitution: false,
      pending: true
    })
    expect(talkFor(story.model.career!).id).toBe("folder")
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
    const manager = managerFor(99, 0).id
    story.send(AppMessage.RivalrySettled({
      manager,
      won: false,
      goalsFor: 0,
      goalsAgainst: 1
    }))
    story.send(AppMessage.CareerFinished({ won: false, tallies: {} }))
    expect(story.model.over).toMatchObject({ won: false, cleared: 0 })
    expect(story.model.career).toBeNull()
    expect(story.model.ledger.runs[0]).toEqual({
      seed: 99,
      champion: false,
      cleared: 0,
      topScorer: null
    })
    expect(story.model.ledger.rivals[manager]).toMatchObject({
      wins: 0,
      losses: 1,
      goalsFor: 0,
      goalsAgainst: 1
    })
  }))))

test("leaving a career match keeps the run and its touchline choice", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 4321, forCareer: true })
      )
    const talk = talkFor(story.model.career!)
    const picked = talk.options[0]!
    story.send(AppMessage.ClickedTalk({ option: picked.id }))
      .send(AppMessage.ClickedKickOffMatch())
    expect(story.model.seed).toBe(matchSeed(story.model.career!))
    story.send(AppMessage.LeftGame())
    expect(story.model.seed).toBeNull()
    expect(story.model.touchline).toBe(false)
    expect(story.model.career?.talk).toBe(picked.id)
    story.send(AppMessage.ClickedContinueCareer())
    expect(story.model.seed).toBeNull()
    expect(story.model.touchline).toBe(true)
    story.send(AppMessage.ClickedTalk({ option: talk.options[1]!.id }))
    expect(story.model.career?.talk).toBe(picked.id)
    story.send(AppMessage.ClickedKickOffMatch())
    expect(story.model.seed).toBe(matchSeed(story.model.career!))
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
    expect(story.model.ledger.rivals.IvoKestrel).toMatchObject({
      wins: 1,
      losses: 1,
      goalsFor: 3,
      goalsAgainst: 2,
      last: { won: false, goalsFor: 0, goalsAgainst: 1 }
    })
  }))))
