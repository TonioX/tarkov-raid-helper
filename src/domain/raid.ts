import { hasMet, type Situation } from './availability.ts'
import { clash as conflict, type GearData, type GearItem, type Offer, type Slot } from './gear.ts'
import { statusOf } from './filter.ts'
import { descendants } from './graph.ts'
import type { Objective, Quest } from './types.ts'

export type Budget = 'best' | 'cheap'

export interface Entry { quest: Quest; objectives: Objective[] }
export interface Use { quest: Quest; objective: Objective }
export interface Purchase { item: GearItem; offer: Offer }

export interface WeaponPick {
  slot: Slot
  /** Item id; its name is in the quest data or in `buy`. */
  id: string
  buy?: Purchase
  ammo?: Purchase
  uses: Use[]
  /** Other weapons that satisfy the same objectives. */
  others: string[]
  mods: string[][]
}

export interface GearPick {
  slot: Slot
  id: string
  buy?: Purchase
  uses: Use[]
}

export type ConflictKind = 'weapon' | 'gear' | 'hours'
export interface Conflict extends Use { kind: ConflictKind }

export interface RaidPlan {
  weapons: WeaponPick[]
  gear: GearPick[]
  conflicts: Conflict[]
  /** Places left empty because a quest forbids what goes there. */
  barred: Slot[]
  /** Items a quest forbids to wear. */
  forbidden: string[]
  /** In-game start and end hours that suit every timed objective. */
  hours: [number, number] | null
  /** Roubles for everything that can be bought. */
  total: number
}

export const ROUNDS = 120

const CAPACITY: Partial<Record<Slot, number>> = { primary: 2, sidearm: 1, melee: 1, grenade: 1, launcher: 1 }

/** Under this, "cheap" would mean useless. */
const FLOOR: Partial<Record<Slot, number>> = { body: 3, carrier: 3, head: 3, backpack: 16, rig: 10, ammo: 20 }

/** Places taken on the character: a plate carrier is also a rig. */
const places = (slot: Slot): Slot[] => (slot === 'carrier' ? ['body', 'rig'] : [slot])

export function bestOffer(s: Situation, item: Pick<GearItem, 'offers'>): Offer | undefined {
  return item.offers
    .filter((o) => hasMet(s, o.trader)
      && (s.profile.loyalty[o.trader] ?? 1) >= o.level
      && (!o.quest || s.progress[s.graph.bySlug.get(o.quest)?.id ?? ''] === 'done'))
    .sort((a, b) => a.price - b.price)[0]
}

function choose(items: GearItem[], s: Situation, budget: Budget): Purchase | undefined {
  const sold = items.flatMap((item): Purchase[] => {
    const offer = bestOffer(s, item)
    return offer ? [{ item, offer }] : []
  })
  const strongest = (a: Purchase, b: Purchase) => b.item.power - a.item.power || a.offer.price - b.offer.price
  if (budget === 'best') return sold.sort(strongest)[0]
  const decent = sold.filter((p) => p.item.power >= (FLOOR[p.item.slot] ?? 0))
  return decent.length
    ? decent.sort((a, b) => a.offer.price - b.offer.price || b.item.power - a.item.power)[0]
    : sold.sort(strongest)[0]
}

/** The source lists "A and B" on two places like "A or B" on one: the place tells them apart. */
export function wearOptions(sets: string[][], slotOf: (id: string) => Slot): string[][] {
  if (sets.some((set) => set.length !== 1)) return sets
  const byPlace = new Map<string, string[]>()
  for (const [id] of sets as [string][]) {
    const slot = slotOf(id)
    const key = slot === 'carrier' ? 'body' : slot
    byPlace.set(key, [...(byPlace.get(key) ?? []), id])
  }
  return [...byPlace.values()].reduce<string[][]>(
    (options, ids) => options.flatMap((set) => ids.map((id) => [...set, id])), [[]])
}

const hoursOf = ([from, to]: [number, number]) =>
  new Set(Array.from({ length: (to - from + 24) % 24 || 24 }, (_, i) => (from + i) % 24))

function rangeOf(hours: Set<number>): [number, number] {
  const from = [...hours].find((h) => !hours.has((h + 23) % 24)) ?? 0
  let to = from
  do to = (to + 1) % 24
  while (hours.has(to) && to !== from)
  return [from, to]
}

export function planRaid(entries: Entry[], data: GearData, s: Situation, budget: Budget): RaidPlan {
  const uses = entries.flatMap(({ quest, objectives }) =>
    objectives.filter((o) => !o.optional).map((objective): Use => ({ quest, objective })))
  const conflicts: Conflict[] = []
  const slotOf = (id: string): Slot => data.slots[id] ?? 'other'
  const sellers = new Map<string, GearItem[]>()
  for (const item of data.items) sellers.set(item.base, [...(sellers.get(item.base) ?? []), item])
  const buy = (id: string) => choose(sellers.get(id) ?? [], s, 'cheap')

  const ammoCache = new Map<string, Purchase | undefined>()
  const ammoFor = (caliber: string | undefined) => {
    if (!caliber) return undefined
    if (!ammoCache.has(caliber)) {
      ammoCache.set(caliber, choose(data.items.filter((i) => i.slot === 'ammo' && i.caliber === caliber), s, budget))
    }
    return ammoCache.get(caliber)
  }

  // Weapons: each time, the one that serves the most objectives still without any.
  const accepts = ({ objective }: Use, id: string) => objective.weapons!.includes(id)
    && (!objective.mods || objective.mods.some((set) => set.every((m) => data.fits[id]?.includes(m))))
  const weapons: WeaponPick[] = []
  let waiting = uses.filter((u) => u.objective.weapons)
  while (waiting.length) {
    const taken = (slot: Slot) => weapons.filter((w) => w.slot === slot).length
    const candidates = [...new Set(waiting.flatMap((u) => u.objective.weapons!))]
      .filter((id) => taken(slotOf(id)) < (CAPACITY[slotOf(id)] ?? 1))
      .map((id) => {
        const bought = buy(id)
        return {
          id,
          bought,
          ammo: ammoFor(data.calibers[id]),
          serves: waiting.filter((u) => accepts(u, id)),
        }
      })
      .filter((c) => c.serves.length)
      .sort((a, b) => b.serves.length - a.serves.length
        || Number(!!b.bought) - Number(!!a.bought)
        || (budget === 'best' ? (b.ammo?.item.power ?? 0) - (a.ammo?.item.power ?? 0) : 0)
        // At equal ammo, price is the only hint of quality the data gives.
        || ((a.bought?.offer.price ?? 0) - (b.bought?.offer.price ?? 0)) * (budget === 'best' ? -1 : 1))
    const pick = candidates[0]
    if (!pick) break
    weapons.push({
      slot: slotOf(pick.id),
      id: pick.id,
      buy: pick.bought,
      ammo: pick.ammo,
      uses: pick.serves,
      others: pick.serves[0]!.objective.weapons!
        .filter((id) => id !== pick.id && pick.serves.every((u) => accepts(u, id))),
      mods: pick.serves.flatMap((u) => u.objective.mods ?? [])
        .filter((set) => set.every((m) => data.fits[pick.id]?.includes(m))),
    })
    waiting = waiting.filter((u) => !pick.serves.includes(u))
  }
  conflicts.push(...waiting.map((u) => ({ ...u, kind: 'weapon' as const })))

  // Clothing the quests require or forbid.
  const worn = new Map<Slot, GearPick>()
  const forbidden = new Set<string>()
  for (const use of uses) {
    const { wearing, notWearing } = use.objective
    if (!wearing && !notWearing) continue
    const fits = (set: string[]) => set.every((id) =>
      !forbidden.has(id) && places(slotOf(id)).every((p) => !worn.has(p) || worn.get(p)!.id === id))
    const options = wearing ? wearOptions(wearing, slotOf).filter(fits) : [[]]
    const clash = [...worn.values()].some((g) => notWearing?.includes(g.id))
    if (!options.length || clash) {
      conflicts.push({ ...use, kind: 'gear' })
      continue
    }
    const cost = (set: string[]) => set.reduce((sum, id) =>
      sum + ([...worn.values()].some((g) => g.id === id) ? 0 : buy(id)?.offer.price ?? 1e9), 0)
    const chosen = options.reduce((a, b) => (cost(b) < cost(a) ? b : a))
    for (const id of chosen) {
      const pick = worn.get(places(slotOf(id))[0]!) ?? { slot: slotOf(id), id, buy: buy(id), uses: [] }
      pick.uses.push(use)
      for (const place of places(slotOf(id))) worn.set(place, pick)
    }
    for (const id of notWearing ?? []) forbidden.add(id)
  }

  // The rest comes from what the traders sell at the player's level.
  const stock = (...slots: Slot[]) => data.items.filter((i) => slots.includes(i.slot))
  const barred: Slot[] = []
  const fill = (slot: Slot, items: GearItem[]) => {
    if (worn.has(slot)) return
    // "Without any armor" is a long list of items, never complete: respect the intent.
    const refused = items.filter((i) => forbidden.has(i.base)).length
    if (refused > items.length * 0.3) {
      barred.push(slot)
      return
    }
    const others = [...worn.values()].flatMap((g) => sellers.get(g.id) ?? [])
    const found = choose(items.filter((i) =>
      !forbidden.has(i.base) && !i.mounted && !others.some((o) => conflict(o, i))), s, budget)
    if (!found) return
    const pick: GearPick = { slot: found.item.slot, id: found.item.base, buy: found, uses: [] }
    for (const place of places(found.item.slot)) worn.set(place, pick)
  }
  if (!weapons.some((w) => w.slot === 'primary')) {
    const ready = stock('primary').filter((i) => i.allround).flatMap((item) => {
      const ammo = ammoFor(item.caliber)
      const offer = bestOffer(s, item)
      return ammo && offer ? [{ item, offer, ammo }] : []
    })
    const decent = ready.filter((r) => r.ammo.item.power >= FLOOR.ammo!)
    const pick = (budget === 'cheap' && decent.length ? decent : ready).sort((a, b) =>
      (budget === 'best' ? b.ammo.item.power - a.ammo.item.power : 0) || a.offer.price - b.offer.price)[0]
    if (pick) {
      weapons.unshift({
        slot: 'primary', id: pick.item.base, buy: pick, ammo: pick.ammo, uses: [], others: [], mods: [],
      })
    }
  }
  fill('body', worn.has('rig') ? stock('body') : stock('body', 'carrier'))
  fill('rig', stock('rig'))
  // Few headsets are sold and many helmets block them: the headset goes first.
  fill('headset', stock('headset'))
  fill('head', stock('head'))
  fill('backpack', stock('backpack'))
  fill('medkit', stock('medkit'))
  if (!worn.get('medkit')?.buy?.item.cures?.includes('HeavyBleeding')) fill('heavyBleed', stock('heavyBleed'))
  fill('fracture', stock('fracture'))
  fill('painkiller', stock('painkiller'))
  fill('surgery', stock('surgery'))

  let hours: Set<number> | null = null
  for (const use of uses) {
    if (!use.objective.hours) continue
    const mine = hoursOf(use.objective.hours)
    const both: Set<number> = hours ? new Set([...hours].filter((h) => mine.has(h))) : mine
    if (both.size) hours = both
    else conflicts.push({ ...use, kind: 'hours' })
  }

  const gear = [...new Set(worn.values())]
  const total = [...weapons, ...gear].reduce((sum, p) => sum + (p.buy?.offer.price ?? 0), 0)
    + weapons.reduce((sum, w) => sum + (w.ammo && w.slot !== 'launcher' ? w.ammo.offer.price * ROUNDS : 0), 0)
  return { weapons, gear, conflicts, barred, forbidden: [...forbidden], hours: hours && rangeOf(hours), total }
}

export const SUGGESTED = 5

/** Quests worth doing together on a map: started first, then finished in one raid, then unlocking the most. */
export function suggestQuests(entries: Entry[], map: string, data: GearData, s: Situation): Quest[] {
  const score = ({ quest, objectives }: Entry) => {
    const inRaid = quest.objectives.filter((o) => !o.optional && o.maps.length)
    return (statusOf(s.progress, quest) === 'active' ? 1000 : 0)
      + (objectives.some((o) => o.maps.length) ? 100 : 0)
      + (inRaid.length && inRaid.every((o) => o.maps.includes(map)) ? 30 : 0)
      + Math.min(descendants(s.graph, quest.slug).size, 20)
      + Math.min(objectives.length, 5)
  }
  const ranked = entries.map((entry) => ({ entry, score: score(entry) })).sort((a, b) => b.score - a.score)
  const chosen: Entry[] = []
  for (const { entry } of ranked) {
    if (chosen.length === SUGGESTED) break
    if (!planRaid([...chosen, entry], data, s, 'best').conflicts.length) chosen.push(entry)
  }
  return chosen.map((e) => e.quest)
}
