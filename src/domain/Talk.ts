import type { Career } from "./Career.ts"
import { managerFor, type Manager } from "./Managers.ts"
import { mixSeeds, pickRandom, seededRandom } from "./Random.ts"

export type TalkEffect =
  | { readonly _tag: "MatchOrders"; readonly amount: number }
  | { readonly _tag: "RunOrder" }
  | { readonly _tag: "MatchSubstitution" }
  | { readonly _tag: "Reroll"; readonly amount: number }
  | { readonly _tag: "Scout" }
  | { readonly _tag: "DraftCard" }

export interface TalkOption {
  readonly id: string
  readonly title: string
  readonly text: string
  readonly effects: ReadonlyArray<TalkEffect>
}

export interface Talk {
  readonly id: string
  readonly title: string
  readonly prompt: string
  readonly options: ReadonlyArray<TalkOption>
}

interface TalkTemplate {
  readonly id: string
  /** The first round in which the talk makes sense. */
  readonly minRound: number
  readonly title: string
  readonly prompt: (rival: Manager) => string
  readonly options: readonly [TalkOption, TalkOption]
}

const order = (amount: number): TalkEffect => ({
  _tag: "MatchOrders",
  amount
})

const talkTemplates: ReadonlyArray<TalkTemplate> = [
  {
    id: "spark",
    minRound: 0,
    title: "A spark in training",
    prompt: () =>
      "The squad is flying this week. Your assistant asks where to aim all that energy.",
    options: [
      {
        id: "spark-attack",
        title: "Let them loose",
        text: "Promise the crowd a show and turn them loose on matchday.",
        effects: [order(1)]
      },
      {
        id: "spark-scout",
        title: "Keep something back",
        text: "Spend the week in the scouting room instead, sharpening your draft list.",
        effects: [{ _tag: "Reroll", amount: 1 }]
      }
    ]
  },
  {
    id: "trialist",
    minRound: 0,
    title: "The trialist",
    prompt: () =>
      "A young hopeful is warming up on the touchline, waiting for a shirt.",
    options: [
      {
        id: "trialist-shirt",
        title: "Give the trialist a shirt",
        text: "A fresh pair of legs on the bench, ready to come on once.",
        effects: [{ _tag: "MatchSubstitution" }]
      },
      {
        id: "trialist-starters",
        title: "Trust the starters",
        text: "No new faces. Just a squad told to go out and entertain.",
        effects: [order(1)]
      }
    ]
  },
  {
    id: "wager",
    minRound: 0,
    title: "The chairman's wager",
    prompt: () =>
      "The chairman will fund an extra scouting trip, but only if the squad trains through the night.",
    options: [
      {
        id: "wager-take",
        title: "Take the deal",
        text: "The scouts get their trip. The squad starts the next match half asleep.",
        effects: [{ _tag: "Reroll", amount: 1 }, order(-1)]
      },
      {
        id: "wager-rest",
        title: "Let them rest",
        text: "Decline the trip. The physio keeps everyone fresh and ready to rotate.",
        effects: [{ _tag: "MatchSubstitution" }]
      }
    ]
  },
  {
    id: "longgame",
    minRound: 0,
    title: "The long game",
    prompt: () =>
      "A veteran coach offers a brutal fitness regime that could change your whole run.",
    options: [
      {
        id: "longgame-buy",
        title: "Buy in",
        text: "One extra order every turn for the rest of the run, but the next match starts two orders short.",
        effects: [{ _tag: "RunOrder" }, order(-2)]
      },
      {
        id: "longgame-light",
        title: "Keep it light",
        text: "Skip the regime. A bright, fresh side goes out next match.",
        effects: [order(1)]
      }
    ]
  },
  {
    id: "academy",
    minRound: 0,
    title: "Academy call-up",
    prompt: () =>
      "Three academy lads are knocking on the door, desperate for a place in the squad.",
    options: [
      {
        id: "academy-pick",
        title: "Widen the draft",
        text: "Give the academy a seat at the table. Your next draft offers one extra card.",
        effects: [{ _tag: "DraftCard" }]
      },
      {
        id: "academy-bench",
        title: "Name them as cover",
        text: "The lads travel with the squad. One of them can come on in a substitution next match.",
        effects: [{ _tag: "MatchSubstitution" }]
      }
    ]
  },
  {
    id: "folder",
    minRound: 1,
    title: "The scout's folder",
    prompt: (rival) =>
      `Your scout has a thick folder on ${rival.name}. It isn't pretty reading, but it's useful.`,
    options: [
      {
        id: "folder-study",
        title: "Study it",
        text: "Take one of their upgrades out of the next match.",
        effects: [{ _tag: "Scout" }]
      },
      {
        id: "folder-bin",
        title: "Bin it",
        text: "Tell the squad to back themselves and play their own game.",
        effects: [order(1)]
      }
    ]
  },
  {
    id: "press",
    minRound: 1,
    title: "The mind game",
    prompt: (rival) =>
      `${rival.name} tells the press your squad is "all upgrades and no brains".`,
    options: [
      {
        id: "press-fire",
        title: "Fire back",
        text: "Rile the dressing room up. They'll run through walls next match.",
        effects: [order(1)]
      },
      {
        id: "press-work",
        title: "Answer on the training ground",
        text: "Stay calm and put the week into preparing your next draft.",
        effects: [{ _tag: "DraftCard" }]
      }
    ]
  },
  {
    id: "dossier",
    minRound: 1,
    title: "The leaked dossier",
    prompt: (rival) =>
      `A rival coach slips you a dossier on ${rival.name}'s habits. It feels a little grubby.`,
    options: [
      {
        id: "dossier-use",
        title: "Use it",
        text: "Neutralise one of their upgrades for the next match.",
        effects: [{ _tag: "Scout" }]
      },
      {
        id: "dossier-burn",
        title: "Don't stoop to it",
        text: "Tear it up and back your own eyes. Your scouts redraw the draft list instead.",
        effects: [{ _tag: "Reroll", amount: 1 }]
      }
    ]
  }
]

/** The touchline decision waiting before a round. It only depends on seed and round. */
export const talkFor = (
  career: Pick<Career, "seed" | "round">
): Talk => {
  const rival = managerFor(career.seed, career.round)
  const pool = talkTemplates.filter((template) =>
    career.round >= template.minRound
  )
  const random = seededRandom(mixSeeds(career.seed, career.round, 0x7a1c))
  const template = pickRandom(pool, random) ?? talkTemplates[0]!
  return {
    id: template.id,
    title: template.title,
    prompt: template.prompt(rival),
    options: template.options
  }
}

export const chosenOption = (
  talk: Talk,
  chosenId: string | null
): TalkOption | undefined =>
  chosenId === null
    ? undefined
    : talk.options.find((option) => option.id === chosenId)

export const effectText = (effect: TalkEffect): string => {
  switch (effect._tag) {
    case "MatchOrders":
      return effect.amount > 0
        ? `+${effect.amount} order${effect.amount === 1 ? "" : "s"} each turn in the next match`
        : `${effect.amount} order${effect.amount === -1 ? "" : "s"} each turn in the next match`
    case "RunOrder":
      return "+1 order each turn for the rest of the run"
    case "MatchSubstitution":
      return "A free substitution in the next match"
    case "Reroll":
      return `+${effect.amount} draft reroll${
        effect.amount === 1 ? "" : "s"
      } for the rest of the run`
    case "Scout":
      return "Cancel one of their upgrades in the next match"
    case "DraftCard":
      return "One extra card in your next draft"
  }
}

export const effectIsCost = (effect: TalkEffect): boolean =>
  effect._tag === "MatchOrders" && effect.amount < 0

export const applyTalk = (career: Career, option: TalkOption): Career => {
  let next: Career = { ...career, talk: option.id }
  for (const effect of option.effects) {
    switch (effect._tag) {
      case "MatchOrders":
        next = { ...next, bonusOrders: next.bonusOrders + effect.amount }
        break
      case "RunOrder":
        next = { ...next, orders: next.orders + 1 }
        break
      case "MatchSubstitution":
        next = { ...next, bonusSubstitution: true }
        break
      case "Reroll":
        next = { ...next, rerolls: next.rerolls + effect.amount }
        break
      case "Scout":
        next = { ...next, blocked: true }
        break
      case "DraftCard":
        next = { ...next, extraDraft: true }
        break
    }
  }
  return next
}

/** Orders the player's side gets each turn in the next match. */
export const matchOrders = (
  career: Pick<Career, "orders" | "bonusOrders">
): number => career.orders + career.bonusOrders

export const matchSubstitution = (
  career: Pick<Career, "substitution" | "bonusSubstitution">
): boolean => career.substitution || career.bonusSubstitution
