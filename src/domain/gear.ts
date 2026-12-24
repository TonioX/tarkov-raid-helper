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
  offers: Offer[]
  /** Armor class, storage cells, penetration or healing points, depending on the slot. */
  power: number
  caliber?: string
  /** Automatic weapon fit as a default choice. */
  allround?: true
  cures?: string[]
}

export interface GearData {
  items: GearItem[]
  /** Slot of every item that a quest requires or forbids. */
  slots: Record<string, Slot>
  /** Caliber of every weapon that a quest names. */
  calibers: Record<string, string>
  /** Weapon -> parts asked by quests that can be mounted on it, directly or through other parts. */
  fits: Record<string, string[]>
}
