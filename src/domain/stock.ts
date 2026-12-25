import type { HideoutUse, Need, NeedUse } from './needs.ts'

/** What the player already holds of one item. */
export interface Held {
  /** Found in raid. */
  raid: number
  /** Bought, crafted, or found but lost the mark. */
  other: number
}

/** Item id -> quantity held. */
export type Stock = Record<string, Held>

export const NONE: Held = { raid: 0, other: 0 }
export const MAX_HELD = 99_999_999

/**
 * What is left to gather. An item found in raid fits any request, the others
 * only fit those that do not ask for it.
 */
export function missingOf(need: Pick<Need, 'total' | 'foundInRaid'>, held: Held = NONE): number {
  const spare = Math.max(0, held.raid - need.foundInRaid)
  return Math.max(0, need.foundInRaid - held.raid)
    + Math.max(0, need.total - need.foundInRaid - held.other - spare)
}

/** Stock only applies to a precise item: with several accepted, it could count twice. */
export const heldFor = (need: Need<NeedUse | HideoutUse>, stock: Stock): Held =>
  (need.items.length === 1 && stock[need.items[0]!]) || NONE

export function withHeld(stock: Stock, item: string, change: Partial<Held>): Stock {
  const held = { ...NONE, ...stock[item], ...change }
  const { [item]: _, ...rest } = stock
  return held.raid || held.other ? { ...rest, [item]: held } : rest
}
