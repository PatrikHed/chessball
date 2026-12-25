import { describe, expect, test } from "bun:test"
import { CAREER_ROUNDS, careerLevels } from "../src/domain/Career.ts"
import {
  careerManagers,
  managerFor,
  managers,
  rivalExtras,
  rivalSetup
} from "../src/domain/Managers.ts"

const careerAt = (seed: number, round: number, blocked = false) => ({
  seed,
  pace: "Rapid" as const,
  round,
  blocked
})

describe("rival managers of the gauntlet", () => {
  test("the gauntlet order is fixed and matches the career levels", () => {
    expect(managers).toHaveLength(CAREER_ROUNDS)
    expect(managers.map((manager) => manager.id)).toEqual([...careerManagers])
    for (let round = 0; round < CAREER_ROUNDS; round++) {
      const manager = managerFor(1, round)
      expect(manager.id).toBe(careerManagers[round]!)
      expect(manager.level).toBe(careerLevels[round]!)
      expect(manager.club.length).toBeGreaterThan(0)
      expect(manager.signature).not.toBeNull()
    }
  })

  test("the first round is bare and every later round brings one upgrade per stage, signature first", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const opener = rivalSetup(careerAt(seed, 0))
      expect(opener.upgrades).toEqual([])
      expect(opener.signature).toBeNull()
      expect(opener.neutralised).toBeNull()
      expect(opener.squad).toHaveLength(8)
      for (let round = 1; round < CAREER_ROUNDS; round++) {
        const setup = rivalSetup(careerAt(seed, round))
        expect(setup.upgrades).toHaveLength(round)
        expect(setup.signature).toEqual(setup.manager.signature!.upgrade)
        expect(setup.upgrades[0]!).toEqual(setup.signature!)
        expect(rivalExtras(setup)).toHaveLength(round - 1)
      }
    }
  })

  test("each signature changes the squad the way their manager describes", () => {
    const setup = (round: number, blocked = false) =>
      rivalSetup(careerAt(5, round, blocked))
    const ebony = (round: number, id: string) =>
      setup(round).squad.find((piece) => piece.id === id)!

    expect(ebony(1, "Ebony/queen").ranges.shot).toBe(2)
    expect(ebony(2, "Ebony/queen").ranges.move).toBe(1)
    expect(ebony(3, "Ebony/king").abilities).toContain("KeeperReach")
    expect(ebony(3, "Ebony/king").ranges.tackle).toBe(1)
    expect(ebony(4, "Ebony/rook").abilities).toContain("Tireless")
    expect(ebony(5, "Ebony/queen").abilities).toContain("Captain")
    expect(ebony(6, "Ebony/queen").abilities).toContain("SideStep")
    expect(setup(7).orders).toBeGreaterThanOrEqual(1)
  })

  test("scouting away a manager's trick neutralises one upgrade and says which", () => {
    const opener = rivalSetup(careerAt(8, 1, true))
    expect(opener.upgrades).toEqual([])
    expect(opener.signature).toBeNull()
    expect(opener.neutralised).toEqual(managers[1]!.signature!.upgrade)

    for (let round = 2; round < CAREER_ROUNDS; round++) {
      const full = rivalSetup(careerAt(8, round))
      const scouted = rivalSetup(careerAt(8, round, true))
      expect(scouted.upgrades).toHaveLength(full.upgrades.length - 1)
      expect(scouted.signature).toEqual(full.signature)
      expect(scouted.neutralised).toEqual(full.upgrades.at(-1)!)
    }
  })
})
