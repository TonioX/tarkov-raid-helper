import { clash, type GearData, type GearItem, type Offer, type Slot } from './gear.ts'
import type { Parcel } from './luggage.ts'
import type { RaidPlan, Use } from './raid.ts'
import { pack, type Placed, type Size } from './pack.ts'

/** Places of the character screen. `rig` may hold a plate carrier, `body` is then empty. */
export const REELS = [
  'primary', 'primaryAmmo', 'sidearm', 'sidearmAmmo', 'back', 'backAmmo',
  'head', 'headset', 'face', 'eyes', 'body', 'rig', 'backpack',
  'grenade', 'medkit', 'heavyBleed', 'painkiller', 'fracture', 'surgery',
] as const
export type Reel = (typeof REELS)[number]

/** Reel -> gear item id. A missing reel is an empty place. */
export type Loadout = Partial<Record<Reel, string>>
export type Style = 'any' | 'poor' | 'solid' | 'chad'
export type Rarity = 'common' | 'rare' | 'elite' | 'legendary'

type AmmoReel = 'primaryAmmo' | 'sidearmAmmo' | 'backAmmo'
export const AMMO_OF = { primary: 'primaryAmmo', sidearm: 'sidearmAmmo', back: 'backAmmo' } as const

const SLOTS: Record<Exclude<Reel, AmmoReel>, Slot[]> = {
  primary: ['primary'], sidearm: ['sidearm'], back: ['primary'],
  head: ['head'], headset: ['headset'], face: ['face'], eyes: ['eyes'],
  body: ['body'], rig: ['rig', 'carrier'], backpack: ['backpack'], grenade: ['grenade'], medkit: ['medkit'],
  heavyBleed: ['heavyBleed'], painkiller: ['painkiller'], fracture: ['fracture'], surgery: ['surgery'],
}

/** A second long weapon is a treat, not the rule. */
const BACK_CHANCE = 0.35

/** Share of each price list a style draws from: this is what makes a kit look like one player's. */
const WINDOW: Record<Exclude<Style, 'any'>, [number, number]> = {
  poor: [0, 0.35], solid: [0.3, 0.75], chad: [0.7, 1],
}

/** What is carried for a weapon: full magazines, or loose rounds when the magazine is fixed. */
export function supplyOf(weapon: GearItem, reel: 'primary' | 'sidearm' | 'back'): { magazines: number; rounds: number } {
  const { magazine } = weapon
  if (!magazine || magazine.fixed) return { magazines: 0, rounds: reel === 'primary' ? 60 : 30 }
  const wanted = reel === 'primary' ? Math.min(4, Math.max(2, Math.ceil(120 / magazine.capacity))) : reel === 'sidearm' ? 3 : 2
  return { magazines: wanted, rounds: wanted * magazine.capacity }
}

/** Whatever the trader level. */
export const cheapest = (item: GearItem): Offer | undefined =>
  [...item.offers].sort((a, b) => a.price - b.price)[0]

/** Sold without the magazine it needs. Break-action guns never have one. */
const isIncomplete = (i: GearItem) => (i.slot === 'primary' || i.slot === 'sidearm')
  && !i.magazine && !/shotgun|sniper|marksman|launcher/.test(i.kind ?? '')

export const reelItems = (gear: GearData, reel: Reel): GearItem[] =>
  reel === 'primaryAmmo' || reel === 'sidearmAmmo' || reel === 'backAmmo'
    ? gear.items.filter((i) => i.slot === 'ammo')
    : gear.items.filter((i) => SLOTS[reel].includes(i.slot) && !i.mounted && !isIncomplete(i) && !/launcher/.test(i.kind ?? ''))

/** Something the quests of a raid ask for: one of `ids` must be carried. */
export interface Requirement { slot: Slot; ids: string[]; uses: Use[]; mods: string[][] }

export interface Rules {
  /** Reel -> items (`base`) it may stop on. */
  only: Partial<Record<Reel, string[]>>
  barred: Slot[]
  forbidden: string[]
  /** Quest items the backpack must hold. */
  parcels: Parcel[]
}

export const requirementsOf = (plan: RaidPlan): Requirement[] => [
  ...plan.weapons.filter((w) => w.uses.length)
    .map((w) => ({ slot: w.slot, ids: [w.id, ...w.others], uses: w.uses, mods: w.mods })),
  ...plan.gear.filter((g) => g.uses.length).map((g) => ({ slot: g.slot, ids: [g.id], uses: g.uses, mods: [] })),
]

export function rulesOf(plan: RaidPlan, parcels: Parcel[] = []): Rules {
  const only: Rules['only'] = {}
  for (const { slot, ids } of requirementsOf(plan)) {
    const reel = slot === 'primary' ? (only.primary ? 'back' : 'primary') : slot === 'carrier' ? 'rig' : slot
    // Knives are chosen by the player, launchers go under a weapon: neither has a reel.
    if ((REELS as readonly string[]).includes(reel)) only[reel as Reel] = ids
  }
  return { only, barred: plan.barred, forbidden: plan.forbidden, parcels }
}

interface RollOptions {
  /** What the quests of a planned raid impose. */
  rules?: Rules
  gear: GearData
  /** What can be bought now, or undefined. */
  offer: (item: GearItem) => Offer | undefined
  style: Style
  /** Places to keep from the previous roll. */
  kept: Loadout
  random?: () => number
}

export function rollKit({ gear, offer, style, kept, rules, random = Math.random }: RollOptions): Loadout {
  const theme = style === 'any' ? (['poor', 'solid', 'chad'] as const)[Math.floor(random() * 3)]! : style
  const byId = new Map(gear.items.map((i) => [i.id, i]))
  const kit: Loadout = {}
  for (const reel of REELS) {
    if (kept[reel] && byId.has(kept[reel])) kit[reel] = kept[reel]
  }

  const pick = (items: GearItem[], worth: (i: GearItem) => number): GearItem | undefined => {
    const list = items.filter(offer).sort((a, b) => worth(a) - worth(b))
    if (!list.length) return undefined
    const [low, high] = WINDOW[theme]
    // Short lists still leave some luck: at least three candidates when there are that many.
    const size = Math.min(list.length, Math.max(3, Math.ceil(list.length * (high - low))))
    const from = Math.min(Math.floor(list.length * low), list.length - size)
    return list[from + Math.floor(random() * size)]
  }
  // Falls back on a free draw when nothing accepted is sold: the kit stays complete.
  const draw = (reel: Reel, items: GearItem[], worth: (i: GearItem) => number) => {
    const ids = rules?.only[reel]
    return (ids && pick(items.filter((i) => ids.includes(i.base)), worth))
      ?? pick(items.filter((i) => !rules?.forbidden.includes(i.base)), worth)
  }
  const price = (i: GearItem) => offer(i)?.price ?? 0
  const roundsOf = (weapon: GearItem) => gear.items.filter((i) => i.slot === 'ammo' && i.caliber === weapon.caliber)

  for (const reel of ['primary', 'sidearm', 'back'] as const) {
    const ammoReel = AMMO_OF[reel]
    if (reel === 'back' && !kit.back && !rules?.only.back && random() >= BACK_CHANCE) continue
    if (!kit[reel]) {
      kit[reel] = draw(reel, reelItems(gear, reel).filter((w) => roundsOf(w).some(offer)), price)?.id
      delete kit[ammoReel]
    }
    const weapon = byId.get(kit[reel] ?? '')
    if (weapon && !kit[ammoReel]) kit[ammoReel] = pick(roundsOf(weapon), (i) => i.power)?.id
  }

  const at = (reel: Reel) => byId.get(kit[reel] ?? '')
  const slotted = (...slots: Slot[]) => gear.items.filter((i) => slots.includes(i.slot))
  const barred = (slot: Slot) => !!rules?.barred.includes(slot)
  const fits = (i: GearItem) => !(['head', 'headset', 'face', 'eyes', 'body', 'rig'] as const)
    .some((r) => at(r) && clash(at(r)!, i))

  // Clothing imposed by a quest goes first, everything else adapts to it.
  for (const reel of ['rig', 'body', 'head', 'headset', 'face', 'eyes'] as const) {
    const ids = rules?.only[reel]
    if (ids && !kit[reel]) kit[reel] = pick(reelItems(gear, reel).filter((i) => ids.includes(i.base) && fits(i)), price)?.id
  }
  if (!kit.body && at('rig')?.slot !== 'carrier' && !barred('body')) {
    // Armor and plate carriers compete for the same protection; a carrier goes in the rig place.
    const armor = draw('body', kit.rig ? slotted('body') : slotted('body', 'carrier'), price)
    if (armor) kit[armor.slot === 'carrier' ? 'rig' : 'body'] = armor.id
  }
  if (!kit.rig && !barred('rig')) kit.rig = draw('rig', slotted('rig'), price)?.id

  // Few headsets are sold and many helmets block them: the headset goes first.
  for (const reel of ['headset', 'head', 'face', 'eyes', 'backpack', 'grenade',
    'medkit', 'heavyBleed', 'painkiller', 'fracture', 'surgery'] as const) {
    if (kit[reel] || barred(reel)) continue
    let items = reelItems(gear, reel).filter(fits)
    if (reel === 'backpack' && rules?.parcels.length) {
      const roomy = items.filter((i) => offer(i) && !pack(i.grids ?? [], rules.parcels).left.length)
      // Nothing holds everything: the largest bags lose the least.
      const cells = (i: GearItem) => (i.grids ?? []).reduce((sum, [w, h]) => sum + w * h, 0)
      items = roomy.length ? roomy : items.filter(offer).sort((a, b) => cells(b) - cells(a)).slice(0, 3)
    }
    kit[reel] = draw(reel, items, price)?.id
  }
  return Object.fromEntries(Object.entries(kit).filter(([, id]) => id)) as Loadout
}

export const encodeKit = (kit: Loadout): string => REELS.map((r) => kit[r] ?? '').join('.')

/** Rebuilds a shared kit; anything unknown or in the wrong place is dropped. */
export function decodeKit(text: string, gear: GearData): Loadout | null {
  const ids = text.split('.')
  if (ids.length !== REELS.length) return null
  const kit: Loadout = {}
  REELS.forEach((reel, i) => {
    if (ids[i] && reelItems(gear, reel).some((item) => item.id === ids[i])) kit[reel] = ids[i]
  })
  return kit.primary ? kit : null
}

/** How exceptional an item is among everything sold for the same place. */
export function rarityOf(item: GearItem, gear: GearData): Rarity {
  const worth = (i: GearItem) => cheapest(i)?.price ?? 0
  const same = gear.items.filter((i) => i.slot === item.slot)
  const cheaper = same.filter((i) => worth(i) < worth(item)).length
  const rank = same.length > 3 ? cheaper / (same.length - 1) : 0
  return rank >= 0.92 ? 'legendary' : rank >= 0.72 ? 'elite' : rank >= 0.4 ? 'rare' : 'common'
}

const RARITY_SCORE: Record<Rarity, number> = { common: 0, rare: 1, elite: 2, legendary: 3 }

/** 0 for a beggar, 3 for a walking bank. Weapon and armor count double. */
export function standing(kit: Loadout, gear: GearData): 0 | 1 | 2 | 3 {
  const byId = new Map(gear.items.map((i) => [i.id, i]))
  let sum = 0
  let weight = 0
  for (const reel of ['primary', 'body', 'head', 'headset', 'rig', 'backpack', 'sidearm'] as const) {
    const item = byId.get(kit[reel] ?? '')
    if (!item) continue
    const w = reel === 'primary' || reel === 'body' || item.slot === 'carrier' ? 2 : 1
    sum += RARITY_SCORE[rarityOf(item, gear)] * w
    weight += w
  }
  const mean = weight ? sum / weight : 0
  return mean >= 2 ? 3 : mean >= 1.25 ? 2 : mean >= 0.55 ? 1 : 0
}

/** Same kit, same name and same challenge, for whoever opens the link. */
export function seedOf(kit: Loadout): number {
  let hash = 2166136261
  for (const char of encodeKit(kit)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return hash >>> 0
}

export interface Stowed { key: string; short: string; icon: string; size: Size; note: string; tint?: string; name?: string; quest?: true }

export interface Stow {
  rig: Array<Placed<Stowed>[]>
  backpack: Array<Placed<Stowed>[]>
  /** Quest items that fit nowhere. */
  left: Parcel[]
}

/** Quest items go in the backpack first, magazines and care in the rig, and each takes what room is left. */
export function stow(kit: Loadout, gear: GearData, parcels: Parcel[] = []): Stow {
  const byId = new Map(gear.items.map((i) => [i.id, i]))
  const at = (reel: Reel) => byId.get(kit[reel] ?? '')
  const items: Stowed[] = []
  for (const reel of ['primary', 'sidearm', 'back'] as const) {
    const weapon = at(reel)
    const ammo = at(AMMO_OF[reel])
    if (!weapon || !ammo) continue
    const { magazines, rounds } = supplyOf(weapon, reel)
    const { magazine } = weapon
    // One magazine is already on the weapon.
    for (let i = 1; magazine && i < magazines; i++) {
      items.push({ ...magazine, key: `${reel}-${i}`, note: `${magazine.capacity}/${magazine.capacity}` })
    }
    for (let left = magazines ? 0 : rounds; left > 0; left -= 20) {
      items.push({ ...ammo, key: `${reel}-r${left}`, note: String(Math.min(20, left)) })
    }
  }
  const grenade = at('grenade')
  if (grenade) items.push({ ...grenade, key: 'grenade-2', note: '' })
  const medkit = at('medkit')
  if (medkit) items.push({ ...medkit, key: 'medkit', note: String(medkit.power) })
  const quest = parcels.map((p): Stowed => (
    { key: p.key, name: p.name, short: p.short, icon: p.icon, size: p.size, tint: p.tint, note: '', quest: true }))
  const [rigGrids, bagGrids] = [at('rig')?.grids ?? [], at('backpack')?.grids ?? []]
  const homeless = new Set(pack(bagGrids, quest).left)
  const rig = pack(rigGrids, [...items, ...homeless])
  const lost = new Set(rig.left.filter((i) => i.quest).map((i) => i.key))
  // Placed in the same order, quest items land where the first try put them.
  const backpack = pack(bagGrids, [...quest.filter((q) => !homeless.has(q)), ...rig.left.filter((i) => !i.quest)])
  return { rig: rig.grids, backpack: backpack.grids, left: parcels.filter((p) => lost.has(p.key)) }
}
