import { keyNeeds, questNeeds, sumNeeds, type KeyNeed, type Need } from './needs.ts'
import type { Size } from './pack.ts'
import type { Entry } from './raid.ts'
import type { GameMap, Item } from './types.ts'

/** What the chosen quests need in the bag before entering a map. */
export interface Luggage {
  /** Items asked at the entrance of the map. */
  access: string[]
  keys: KeyNeed[]
  /** Items to place or use, with how many. */
  bring: Need[]
  /** Quest items to put somewhere. */
  carried: string[]
}

export function luggageOf(entries: Entry[], map: GameMap): Luggage {
  const needs = entries.flatMap(({ quest, objectives }) => questNeeds(quest).filter((n) => objectives.includes(n.objective)))
  return {
    access: map.accessKeys,
    keys: keyNeeds(entries),
    bring: sumNeeds(needs.filter((n) => n.kind === 'place' || n.kind === 'use')),
    carried: entries.flatMap(({ objectives }) =>
      objectives.filter((o) => o.type === 'plantQuestItem' && !o.optional).flatMap((o) => o.items ?? [])),
  }
}

export interface Parcel { key: string; name: string; short: string; icon: string; size: Size; tint?: string; others: number }

/** One parcel per item to carry. Among alternatives, the smallest is taken. */
export function parcelsOf(luggage: Luggage, items: Record<string, Item>): Parcel[] {
  const area = (id: string) => (items[id] ? items[id].size[0] * items[id].size[1] : Infinity)
  const parcels = (prefix: string, ids: string[], count: number): Parcel[] => {
    const id = ids.reduce((a, b) => (area(b) < area(a) ? b : a))
    const item = items[id]
    if (!item) return []
    return Array.from({ length: count }, (_, i) => (
      { key: `${prefix}-${id}-${i}`, name: item.name, short: item.short, icon: item.icon, size: item.size, tint: item.tint, others: ids.length - 1 }))
  }
  return [
    ...luggage.carried.flatMap((id, i) => parcels(`quest${i}`, [id], 1)),
    ...luggage.bring.flatMap((n, i) => parcels(`bring${i}`, n.items, n.total)),
    ...luggage.access.flatMap((id) => parcels('access', [id], 1)),
    ...luggage.keys.flatMap((k, i) => parcels(`key${i}`, k.items, 1)),
  ].sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])
}
