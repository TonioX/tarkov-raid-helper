import type { Size } from './pack.ts'

export type Slot =
  | 'primary' | 'sidearm' | 'melee' | 'grenade' | 'launcher'
  | 'body' | 'carrier' | 'rig' | 'head' | 'headset' | 'face' | 'eyes' | 'backpack'
  | 'ammo' | 'medkit' | 'heavyBleed' | 'fracture' | 'painkiller' | 'surgery' | 'other'

/** One way to buy an item from a trader. */
export interface Offer {
  trader: string
  level: number
  /** Roubles, converted when the trader uses another currency. */
  price: number
  /** Slug of the quest that unlocks the offer. */
  quest?: string
}

/** Something a trader sells ready to use. */
export interface GearItem {
  id: string
  /** Item named by quests: a weapon is sold as a complete build of it. */
  base: string
  name: string
  short: string
  icon: string
  slot: Slot
  /** Empty for knives, which are not sold. */
  offers: Offer[]
  /** Armor class, storage cells, penetration or healing points, depending on the slot. */
  power: number
  caliber?: string
  /** Automatic weapon fit as a default choice. */
  allround?: true
  cures?: string[]
  /** Weapon category of the source, such as "shotgun". */
  kind?: string
  /** Background color of the item in the game. */
  tint?: string
  /** Cells taken in the inventory. */
  size: Size
  /** Compartments of a rig or backpack. */
  grids?: Size[]
  /** Column and row of each compartment, in cells. */
  layout?: Array<[col: number, row: number]>
  /** Magazine delivered with a weapon. `fixed` ones stay on it. */
  magazine?: { short: string; icon: string; size: Size; capacity: number; tint?: string; fixed?: true }
  /** Headset that only clips onto a helmet. */
  mounted?: true
  /** `base` of the clothing that cannot be worn together with this. */
  conflicts?: string[]
}

export const clash = (a: GearItem, b: GearItem): boolean =>
  !!a.conflicts?.includes(b.base) || !!b.conflicts?.includes(a.base)

export interface GearData {
  items: GearItem[]
  /** Slot of every item that a quest requires or forbids. */
  slots: Record<string, Slot>
  /** Caliber of every weapon that a quest names. */
  calibers: Record<string, string>
  /** Weapon -> parts asked by quests that can be mounted on it, directly or through other parts. */
  fits: Record<string, string[]>
}
