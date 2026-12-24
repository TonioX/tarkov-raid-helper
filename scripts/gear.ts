import type { GearData, GearItem, Slot } from '../src/domain/gear.ts'

type Raw = any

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
const ALLROUND = new Set(['assault-rifle', 'assault-carbine', 'smg'])

/** Everything the raid planner needs: what traders sell, and what quests ask to use or wear. */
export function gearData(items: Raw, tasks: Raw, traders: Raw, strings: Record<string, string>): GearData {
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
    if (slot === 'medkit') return p.hitpoints ?? 0
    if (slot === 'backpack' || slot === 'rig') return p.capacity ?? 0
    return 0
  }

  const sold: GearItem[] = Object.values<Raw>(items.items).flatMap((item): GearItem[] => {
    if (!item.buyFromTrader?.length) return []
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
      offers: item.buyFromTrader.map((o: Raw) => ({
        trader: traders[o.trader].normalizedName,
        level: o.minTraderLevel ?? 1,
        price: o.priceRUB,
        ...(o.taskUnlock && tasks.tasks[o.taskUnlock] && { quest: tasks.tasks[o.taskUnlock].normalizedName }),
      })),
      ...(base.properties?.caliber && { caliber: base.properties.caliber }),
      ...(ALLROUND.has(category(base)) && { allround: true as const }),
      ...(slot === 'medkit' && { cures: base.properties.cures ?? [] }),
    }]
  })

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
