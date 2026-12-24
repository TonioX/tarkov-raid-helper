import type { Offer } from '../src/domain/gear.ts'
import type { Ammo, Arsenal, ArsenalNames, Part, PartIndex, Slot, Tree, Weapon } from '../src/domain/weapon.ts'

type Raw = any
type Strings = Record<string, string>

const typeOf = (item: Raw): string => item?.properties?.propertiesType ?? ''
const isAmmo = (item: Raw) => typeOf(item) === 'ItemPropertiesAmmo'

/** Weapons, every part that fits on them, and rounds. The words are kept apart, one set per language. */
export function arsenalData(items: Raw, tasks: Raw, traders: Raw): { arsenal: Arsenal; names: (strings: Strings) => ArsenalNames } {
  const all: Record<string, Raw> = items.items
  const rawWeapons = Object.values(all).filter((i) => typeOf(i) === 'ItemPropertiesWeapon' && i.properties.presets?.length)
  const rawAmmo = Object.values(all).filter(isAmmo)
  const ammoIndex = new Map(rawAmmo.map((a, i) => [a.id, i]))

  // Slots that take rounds, such as the chambers of a revolver, are not places for parts.
  const slotsOf = (item: Raw): Raw[] => (item.properties?.slots ?? [])
    .filter((s: Raw) => s.filters.allowedItems.some((id: string) => all[id] && !isAmmo(all[id])))
  const partIndex = new Map<string, PartIndex>()
  const rawParts: Raw[] = []
  const queue = [...rawWeapons]
  while (queue.length) {
    for (const slot of slotsOf(queue.pop())) {
      for (const id of slot.filters.allowedItems) {
        if (partIndex.has(id) || !all[id] || isAmmo(all[id])) continue
        partIndex.set(id, rawParts.length)
        rawParts.push(all[id])
        queue.push(all[id])
      }
    }
  }

  const lists: PartIndex[][] = []
  const listIndex = new Map<string, number>()
  const listOf = (ids: string[]): number => {
    const list = ids.flatMap((id) => partIndex.get(id) ?? [])
    const key = list.join()
    if (!listIndex.has(key)) {
      listIndex.set(key, lists.length)
      lists.push(list)
    }
    return listIndex.get(key)!
  }
  const slotNames = new Set<string>()
  const toSlots = (item: Raw): Slot[] | undefined => {
    const slots = slotsOf(item).map((s): Slot => {
      slotNames.add(s.name)
      return { name: s.name, ...(s.required && { required: true as const }), list: listOf(s.filters.allowedItems) }
    })
    return slots.length ? slots : undefined
  }
  const toOffers = (item: Raw): Offer[] | undefined => (item.buyFromTrader?.length ? item.buyFromTrader.map((o: Raw): Offer => ({
    trader: traders[o.trader].normalizedName,
    level: o.minTraderLevel ?? 1,
    price: o.priceRUB,
    ...(o.taskUnlock && tasks.tasks[o.taskUnlock] && { quest: tasks.tasks[o.taskUnlock].normalizedName }),
  })) : undefined)
  const toPart = (item: Raw): Part => {
    const p = item.properties ?? {}
    const conflicts = (item.conflictingItems ?? []).flatMap((id: string) => partIndex.get(id) ?? [])
    return {
      id: item.id,
      ergonomics: p.ergonomics || undefined,
      recoil: p.recoilModifier || undefined,
      accuracy: p.accuracyModifier || undefined,
      velocity: item.velocity || undefined,
      weight: item.weight ?? 0,
      spread: p.centerOfImpact || undefined,
      deviation: p.deviationMax || undefined,
      capacity: p.capacity || undefined,
      sighting: p.sightingRange || undefined,
      slots: toSlots(item),
      conflicts: conflicts.length ? conflicts : undefined,
      offers: toOffers(item),
    }
  }

  const parts = rawParts.map(toPart)
  const incomplete: string[] = []
  const usedPresets = new Set<string>()
  const weapons = rawWeapons.map((item): Weapon => {
    const p = item.properties
    const presets = p.presets.flatMap((id: string) => {
      const preset = all[id]
      if (!preset) return []
      const pool = preset.containsItems
        .filter((c: Raw) => c.item !== item.id && partIndex.has(c.item))
        .flatMap((c: Raw) => Array<PartIndex>(c.count).fill(partIndex.get(c.item)!))
      const tree = assemble(toSlots(item) ?? [], pool, parts, lists)
      if (!tree) { incomplete.push(preset.normalizedName); return [] }
      usedPresets.add(id)
      const q = preset.properties
      return [{ id, tree, reference: [q.ergonomics, q.recoilVertical, q.recoilHorizontal, q.moa ?? null] }]
    })
    // The game's own default comes first.
    presets.sort((a: { id: string }, b: { id: string }) => Number(b.id === p.defaultPreset) - Number(a.id === p.defaultPreset))
    return {
      ...toPart(item),
      kind: items.itemCategories[item.categories[0]]?.normalizedName ?? '',
      caliber: p.caliber,
      deviation: undefined,
      recoilVertical: p.recoilVertical,
      recoilHorizontal: p.recoilHorizontal,
      curve: p.deviationCurve,
      fireRate: p.fireRate,
      modes: p.fireModes ?? [],
      ammo: (p.allowedAmmo ?? []).flatMap((id: string) => ammoIndex.get(id) ?? []),
      defaultAmmo: ammoIndex.get(p.defaultAmmo),
      presets,
    }
  }).filter((w) => w.presets.length && w.ammo.length)
  if (incomplete.length > 10) throw new Error(`${incomplete.length} modèles d'armes impossibles à reconstruire`)

  const ammo = rawAmmo.map((item): Ammo => {
    const p = item.properties
    return {
      id: item.id,
      penetration: p.penetrationPower,
      damage: p.damage,
      armorDamage: p.armorDamage,
      projectiles: p.projectileCount || 1,
      coefficient: p.ballisticCoeficient,
      speed: p.initialSpeed,
      accuracy: p.accuracyModifier || undefined,
      recoil: p.recoilModifier || undefined,
      offers: toOffers(item),
    }
  })

  const names = (strings: Strings): ArsenalNames => {
    const pair = (item: Raw): [string, string] => [strings[item.name] ?? item.name, strings[item.shortName] ?? item.shortName]
    return {
      parts: rawParts.map(pair),
      weapons: weapons.map((w) => pair(all[w.id])),
      ammo: rawAmmo.map(pair),
      presets: Object.fromEntries([...usedPresets].map((id) => [id, pair(all[id])[1]])),
      slots: Object.fromEntries([...slotNames].map((key) => [key, strings[key] ?? key])),
      kinds: Object.fromEntries(Object.values<Raw>(items.itemCategories)
        .filter((c) => weapons.some((w) => w.kind === c.normalizedName)).map((c) => [c.normalizedName, strings[c.name] ?? c.name])),
    }
  }
  return { arsenal: { parts, lists, weapons, ammo }, names }
}

/** The source lists the parts of a complete weapon flat: finds which slot holds each one. */
export function assemble(slots: Slot[], pool: PartIndex[], parts: Part[], lists: PartIndex[][]): Tree | null {
  const root: Tree = {}
  let budget = 200_000
  type Open = { slot: Slot; index: number; into: Tree }
  const open = (list: Slot[] | undefined, into: Tree): Open[] => (list ?? []).map((slot, index) => ({ slot, index, into }))
  const fill = (queue: Open[], left: PartIndex[]): boolean => {
    if (!left.length) return true
    if (!queue.length || --budget < 0) return false
    const [{ slot, index, into }, ...rest] = queue as [Open, ...Open[]]
    for (const part of new Set(left.filter((p) => lists[slot.list]!.includes(p)))) {
      const others = [...left]
      others.splice(others.indexOf(part), 1)
      const children: Tree = {}
      into[index] = [part, children]
      if (fill([...open(parts[part]!.slots, children), ...rest], others)) return true
      delete into[index]
    }
    return fill(rest, left)
  }
  return fill(open(slots, root), pool) ? root : null
}
