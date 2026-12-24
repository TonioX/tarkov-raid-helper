import type { GearData, GearItem, Slot } from '../src/domain/gear.ts'
import type { Size } from '../src/domain/pack.ts'

type Raw = any

/** Item id -> width, height, column and row of each compartment. */
export type Layouts = Record<string, Array<[width: number, height: number, col: number, row: number]>>

const sizesOf = (cells: number[][]) => cells.map(([w, h]) => `${w}x${h}`).sort().join()

/** The survey is made by hand: a few entries are wrong. */
const overlaps = (cells: Layouts[string]) => cells.some(([aw, ah, ax, ay], i) =>
  cells.some(([bw, bh, bx, by], j) => i < j && ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah))

/** Known positions, or for a new item the largest compartment on top and the others in rows under it. */
export function arrange(sizes: Size[], known: Layouts[string] | undefined, minWidth: number): Pick<GearItem, 'grids' | 'layout'> {
  if (known && sizesOf(known) === sizesOf(sizes) && !overlaps(known)) {
    return { grids: known.map(([w, h]) => [w, h]), layout: known.map(([, , col, row]) => [col, row]) }
  }
  const grids = [...sizes].sort((a, b) => b[0] * b[1] - a[0] * a[1])
  const width = Math.max(minWidth, ...grids.map(([w]) => w))
  let col = 0
  let row = 0
  let tallest = 0
  const layout = grids.map(([w, h]): [number, number] => {
    if (col + w > width) {
      col = 0
      row += tallest
      tallest = 0
    }
    const at: [number, number] = [col, row]
    col += w
    tallest = Math.max(tallest, h)
    return at
  })
  return { grids, layout }
}

const SLOT_BY_CATEGORY: Record<string, Slot> = {
  'assault-rifle': 'primary', 'assault-carbine': 'primary', smg: 'primary', shotgun: 'primary',
  'revolver-shotgun': 'primary', 'sniper-rifle': 'primary', 'marksman-rifle': 'primary', 's-a-w': 'primary',
  'l-m-g': 'primary', 'grenade-launcher': 'primary', 'revolver-launcher': 'primary', 'rocket-launcher': 'primary',
  handgun: 'sidearm', 'revolver-pistol': 'sidearm',
  'one-handed-short-melee': 'melee', 'one-handed-long-melee': 'melee',
  'throwable-weapon': 'grenade', ubgl: 'launcher',
  armor: 'body', 'plate-carrier': 'carrier', 'chest-rig': 'rig',
  helmet: 'head', hat: 'head', 'head-set': 'headset', 'helmet-head-set': 'headset',
  'gas-mask': 'face', mask: 'face', 'ballistic-mask': 'face', 'vis-observ-device': 'eyes',
  backpack: 'backpack',
}
const WORN = new Set<Slot>(['head', 'headset', 'face', 'eyes', 'body', 'carrier', 'rig'])
const ALLROUND = new Set(['assault-rifle', 'assault-carbine', 'smg'])

/** Everything the raid planner needs: what traders sell, and what quests ask to use or wear. */
export function gearData(items: Raw, tasks: Raw, traders: Raw, strings: Record<string, string>, layouts: Layouts): GearData {
  const category = (item: Raw): string => items.itemCategories[item.categories[0]]?.normalizedName ?? ''
  const slotOf = (item: Raw): Slot => {
    const p = item.properties ?? {}
    switch (p.propertiesType) {
      case 'ItemPropertiesAmmo': return 'ammo'
      case 'ItemPropertiesMedKit': return 'medkit'
      case 'ItemPropertiesPainkiller': return 'painkiller'
      case 'ItemPropertiesSurgicalKit': return 'surgery'
      case 'ItemPropertiesMedicalItem':
        return p.cures?.includes('HeavyBleeding') ? 'heavyBleed' : p.cures?.includes('Fracture') ? 'fracture' : 'other'
      default: return SLOT_BY_CATEGORY[category(item)] ?? 'other'
    }
  }

  const power = (slot: Slot, base: Raw, complete: boolean): number => {
    const p = base.properties ?? {}
    if (slot === 'body' || slot === 'carrier') {
      if (complete) return p.class ?? 0
      // Sold bare: only what is sewn in protects, removable plates are not included.
      return Math.max(0, ...(p.armorSlots ?? []).filter((a: Raw) => !a.allowedPlates?.length).map((a: Raw) => a.class ?? 0))
    }
    if (slot === 'head') return p.class ?? 0
    if (slot === 'ammo') return p.penetrationPower ?? 0
    if (slot === 'melee') return p.slashDamage ?? 0
    if (slot === 'medkit') return p.hitpoints ?? 0
    if (slot === 'backpack' || slot === 'rig') return p.capacity ?? 0
    return 0
  }

  const magazineOf = (build: Raw, weapon: Raw): Pick<GearItem, 'magazine'> => {
    const magazine = (build.containsItems ?? []).map((c: Raw) => items.items[c.item])
      .find((i: Raw) => i?.properties?.propertiesType === 'ItemPropertiesMagazine')
    if (!magazine) return {}
    const slot = weapon.properties.slots?.find((s: Raw) => s.nameId === 'mod_magazine')
    const { capacity } = magazine.properties
    return {
      magazine: {
        short: strings[magazine.shortName] ?? magazine.shortName,
        icon: magazine.iconLink,
        size: [magazine.width, magazine.height],
        capacity,
        tint: magazine.backgroundColor,
        // Tubes and internal magazines are part of the weapon: loose rounds are carried instead.
        ...((slot?.required || capacity <= 5) && { fixed: true as const }),
      },
    }
  }

  const sold: GearItem[] = Object.values<Raw>(items.items).flatMap((item): GearItem[] => {
    const melee = item.properties?.propertiesType === 'ItemPropertiesMelee'
    if (!item.buyFromTrader?.length && !melee) return []
    const preset = item.properties?.propertiesType === 'ItemPropertiesPreset'
    const base = preset ? items.items[item.properties.baseItem] : item
    if (!base) return []
    const slot = slotOf(base)
    if (slot === 'other') return []
    // Weapons sold on their own are bare receivers: only complete builds are usable.
    if (!preset && base.properties?.propertiesType === 'ItemPropertiesWeapon') return []
    return [{
      id: item.id,
      base: base.id,
      name: strings[base.name] ?? base.name,
      short: strings[base.shortName] ?? base.shortName,
      icon: item.iconLink,
      slot,
      power: power(slot, base, preset),
      offers: (item.buyFromTrader ?? []).map((o: Raw) => ({
        trader: traders[o.trader].normalizedName,
        level: o.minTraderLevel ?? 1,
        price: o.priceRUB,
        ...(o.taskUnlock && tasks.tasks[o.taskUnlock] && { quest: tasks.tasks[o.taskUnlock].normalizedName }),
      })),
      size: [base.width, base.height],
      ...(base.backgroundColor && { tint: base.backgroundColor }),
      ...(['rig', 'carrier', 'backpack'].includes(slot)
        && arrange(
          (base.properties.grids ?? []).map((g: Raw): Size => [g.width, g.height]),
          layouts[base.id],
          slot === 'backpack' ? 0 : 5,
        )),
      ...(preset && magazineOf(item, base)),
      ...(base.properties?.caliber && { caliber: base.properties.caliber }),
      ...((slot === 'primary' || slot === 'sidearm') && { kind: category(base) }),
      ...(category(base) === 'helmet-head-set' && { mounted: true as const }),
      ...(ALLROUND.has(category(base)) && { allround: true as const }),
      ...(slot === 'medkit' && { cures: base.properties.cures ?? [] }),
    }]
  })

  // The source lists every conflicting item: keep those that are sold and worn.
  const worn = new Set(sold.filter((i) => WORN.has(i.slot)).map((i) => i.base))
  for (const item of sold) {
    if (!WORN.has(item.slot)) continue
    const conflicts = (items.items[item.base].conflictingItems ?? []).filter((id: string) => worn.has(id))
    if (conflicts.length) item.conflicts = conflicts
  }

  /** Every part reachable from a weapon by following what each slot accepts. */
  const mountable = (weapon: string): Set<string> => {
    const seen = new Set<string>()
    const stack = [weapon]
    while (stack.length) {
      for (const slot of items.items[stack.pop()!]?.properties?.slots ?? []) {
        for (const id of slot.filters?.allowedItems ?? []) {
          if (!seen.has(id)) { seen.add(id); stack.push(id) }
        }
      }
    }
    return seen
  }

  const fits: GearData['fits'] = {}
  const slots: GearData['slots'] = {}
  const calibers: GearData['calibers'] = {}
  for (const task of Object.values<Raw>(tasks.tasks)) {
    for (const o of task.objectives) {
      const mods: string[] = (o.usingWeaponMods ?? []).flat().map((m: Raw) => (typeof m === 'string' ? m : m.id))
      if (mods.length) {
        for (const weapon of o.usingWeapon ?? []) {
          const parts = mountable(weapon)
          fits[weapon] = [...new Set([...(fits[weapon] ?? []), ...mods.filter((m) => parts.has(m))])]
        }
      }
      for (const ref of [...(o.usingWeapon ?? []), ...(o.wearing ?? []).flat(), ...(o.notWearing ?? [])]) {
        const item = items.items[typeof ref === 'string' ? ref : ref.id]
        slots[item.id] = slotOf(item)
        if (item.properties?.propertiesType === 'ItemPropertiesWeapon') calibers[item.id] = item.properties.caliber
      }
    }
  }
  return { items: sold, slots, calibers, fits }
}
