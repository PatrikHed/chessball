export const mixSeeds = (...values: ReadonlyArray<number>): number => {
  let hash = 2166136261
  for (const value of values) {
    hash ^= value | 0
    hash = Math.imul(hash, 16777619)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 1274126177)
  }
  return (hash >>> 0) || 1
}

export const seededRandom = (seed: number): (() => number) => {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const pickRandom = <A>(
  items: ReadonlyArray<A>,
  random: () => number
): A | undefined =>
  items.length === 0
    ? undefined
    : items[Math.floor(random() * items.length)]
