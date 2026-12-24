import type { Offer } from './gear.ts'

/** Index of a part in `Arsenal.parts`. */
export type PartIndex = number

export interface Slot {
  /** Key of the slot label. */
  name: string
  required?: true
  /** Index in `Arsenal.lists`: the parts that fit. */
  list: number
}

export interface Part {
  id: string
  ergonomics?: number
  /** Fraction: -0.1 removes 10 % of the recoil. */
  recoil?: number
  /** Fraction: positive is more accurate. */
  accuracy?: number
  /** Percent of the muzzle velocity. */
  velocity?: number
  weight: number
  /** Dispersion of a barrel. */
  spread?: number
  deviation?: number
  /** Rounds of a magazine. */
  capacity?: number
  sighting?: number
  slots?: Slot[]
  conflicts?: PartIndex[]
  offers?: Offer[]
}

export interface Weapon extends Part {
  kind: string
  caliber: string
  recoilVertical: number
  recoilHorizontal: number
  curve: number
  fireRate: number
  modes: string[]
  ammo: number[]
  defaultAmmo?: number
  /** `reference`: ergonomics, recoils and spread worked out by tarkov.dev. They check our formulas. */
  presets: Array<{ id: string; tree: Tree; reference: [number, number, number, number | null] }>
}

export interface Ammo {
  id: string
  penetration: number
  damage: number
  armorDamage: number
  /** Pellets of a cartridge. */
  projectiles: number
  coefficient: number
  speed: number
  accuracy?: number
  recoil?: number
  offers?: Offer[]
}

export interface Arsenal { parts: Part[]; lists: PartIndex[][]; weapons: Weapon[]; ammo: Ammo[] }

export interface ArsenalNames {
  parts: Array<[name: string, short: string]>
  weapons: Array<[name: string, short: string]>
  ammo: Array<[name: string, short: string]>
  presets: Record<string, string>
  slots: Record<string, string>
  kinds: Record<string, string>
}

/** Mounted parts: slot number -> part and what is mounted on it. */
export type Tree = { [slot: string]: [PartIndex, Tree?] }
/** Slot numbers from the weapon down to a place. */
export type Path = number[]

export interface Mounted { path: Path; part: PartIndex }

export function mounted(tree: Tree, path: Path = []): Mounted[] {
  return Object.entries(tree).flatMap(([slot, [part, children]]) => {
    const here = [...path, Number(slot)]
    return [{ path: here, part }, ...(children ? mounted(children, here) : [])]
  })
}

export function partAt(tree: Tree, path: Path): PartIndex | undefined {
  let level: Tree | undefined = tree
  let part: PartIndex | undefined
  for (const slot of path) {
    const entry: [PartIndex, Tree?] | undefined = level?.[slot]
    if (!entry) return undefined
    part = entry[0]
    level = entry[1]
  }
  return part
}

const childrenAt = (tree: Tree, path: Path): Tree => {
  let level = tree
  for (const slot of path) level = level[slot]?.[1] ?? {}
  return level
}

/** Moves what was on the old part to the new one, where a slot of the same name accepts it. */
function carryOver(arsenal: Arsenal, from: Part, children: Tree, to: Part): Tree {
  const out: Tree = {}
  for (const [slot, entry] of Object.entries(children)) {
    const name = from.slots?.[Number(slot)]?.name
    const target = to.slots?.findIndex((s, i) => !out[i] && s.name === name && arsenal.lists[s.list]!.includes(entry[0])) ?? -1
    if (target >= 0) out[target] = entry
  }
  return out
}

/** Mounts a part, or empties the place with `null`. The given tree is left untouched. */
export function mount(arsenal: Arsenal, tree: Tree, path: Path, part: PartIndex | null): Tree {
  const [slot, ...rest] = path
  const next: Tree = { ...tree }
  if (rest.length) {
    const entry = tree[slot!]
    if (!entry) return tree
    next[slot!] = [entry[0], mount(arsenal, entry[1] ?? {}, rest, part)]
    return next
  }
  const old = tree[slot!]
  delete next[slot!]
  if (part !== null) {
    next[slot!] = [part, old ? carryOver(arsenal, arsenal.parts[old[0]]!, old[1] ?? {}, arsenal.parts[part]!) : {}]
  }
  return next
}

/** Every place to show: the weapon's own, then those of each mounted part. */
export interface Group { owner: PartIndex | null; path: Path; slots: Slot[] }

export function groups(arsenal: Arsenal, weapon: Weapon, tree: Tree): Group[] {
  const out: Group[] = [{ owner: null, path: [], slots: weapon.slots ?? [] }]
  for (const { path, part } of mounted(tree)) {
    const { slots } = arsenal.parts[part]!
    if (slots?.length) out.push({ owner: part, path, slots })
  }
  return out
}

/** Required places left empty. */
export const missing = (arsenal: Arsenal, weapon: Weapon, tree: Tree): string[] =>
  groups(arsenal, weapon, tree).flatMap(({ path, slots }) => {
    const filled = childrenAt(tree, path)
    return slots.flatMap((s, i) => (s.required && !filled[i] ? [s.name] : []))
  })

/** Parts already mounted that forbid this one, those it would replace being left out. */
export function blockers(arsenal: Arsenal, weapon: Weapon, tree: Tree, path: Path, part: PartIndex): PartIndex[] {
  const replaced = path.join('.')
  const candidate = arsenal.parts[part]!
  return mounted(tree)
    .filter((m) => { const at = m.path.join('.'); return at !== replaced && !at.startsWith(`${replaced}.`) })
    .map((m) => m.part)
    .filter((other) => candidate.conflicts?.includes(other) || arsenal.parts[other]!.conflicts?.includes(part))
    .concat(weapon.conflicts?.includes(part) ? [part] : [])
}

export interface Stats {
  ergonomics: number
  recoilVertical: number
  recoilHorizontal: number
  /** Minutes of angle: smaller is better. */
  spread: number
  weight: number
  /** m/s with the chosen round. */
  velocity: number | null
  fireRate: number
  capacity: number
  sighting: number
}

/** Extra spread of a barrel at full durability, from the game's wear curve. */
function deviationFactor(curve: number, max: number): number {
  const rest = 100 - 2 * curve
  const q = rest === 0 ? 100 / (2 * curve) : (-curve + Math.sqrt(rest * 100 + curve)) / rest
  const r = 1 - q
  return r * r * max + 2 * q * r * curve + q * q
}

export function statsOf(arsenal: Arsenal, weapon: Weapon, tree: Tree, ammo?: Ammo): Stats {
  const parts = mounted(tree).map((m) => arsenal.parts[m.part]!)
  const sum = (read: (p: Part) => number | undefined) => parts.reduce((total, p) => total + (read(p) ?? 0), 0)
  const recoil = 1 + sum((p) => p.recoil) + (ammo?.recoil ?? 0)
  const accuracy = ammo?.accuracy ?? 0
  const deviation = parts.reduce((max, p) => p.deviation || max, 100)
  return {
    ergonomics: Math.min(100, Math.max(0, (weapon.ergonomics ?? 0) + sum((p) => p.ergonomics))),
    recoilVertical: weapon.recoilVertical * recoil,
    recoilHorizontal: weapon.recoilHorizontal * recoil,
    // 2.9089 cm at 100 m is one minute of angle.
    spread: ((weapon.spread ?? 0) + sum((p) => p.spread)) * deviationFactor(weapon.curve, deviation) * (100 / 2.9089)
      * (1 - sum((p) => p.accuracy)) * (accuracy <= 0 ? 1 - accuracy : 1 / (1 + accuracy)),
    weight: weapon.weight + sum((p) => p.weight),
    velocity: ammo ? muzzleVelocity(arsenal, weapon, tree, ammo) : null,
    fireRate: weapon.fireRate,
    capacity: sum((p) => p.capacity),
    sighting: parts.reduce((max, p) => Math.max(max, p.sighting ?? 0), weapon.sighting ?? 0),
  }
}

export const muzzleVelocity = (arsenal: Arsenal, weapon: Weapon, tree: Tree, ammo: Ammo): number =>
  ammo.speed * (1 + mounted(tree).reduce((sum, m) => sum + (arsenal.parts[m.part]!.velocity ?? 0), weapon.velocity ?? 0) / 100)

/** Preset sharing the most parts with a build: its picture is the closest there is. */
export function closestPreset(weapon: Weapon, tree: Tree): { id: string; exact: boolean } | null {
  const mine = new Set(mounted(tree).map((m) => `${m.path.join('.')}:${m.part}`))
  let best: { id: string; exact: boolean; score: number } | null = null
  for (const preset of weapon.presets) {
    const theirs = mounted(preset.tree).map((m) => `${m.path.join('.')}:${m.part}`)
    const same = theirs.filter((k) => mine.has(k)).length
    const score = same / Math.max(1, theirs.length + mine.size - same)
    if (!best || score > best.score) best = { id: preset.id, exact: score === 1, score }
  }
  return best && { id: best.id, exact: best.exact }
}

/* Address of a build: weapon id, then each part in tree order as depth, slot and id. */

const ID = 24

export function encodeBuild(arsenal: Arsenal, weapon: Weapon, tree: Tree): string {
  return weapon.id + mounted(tree)
    .map((m) => `${(m.path.length - 1).toString(36)}${m.path.at(-1)!.toString(36)}${arsenal.parts[m.part]!.id}`).join('')
}

/** Parts that no longer exist or no longer fit are dropped, with what was on them. */
export function decodeBuild(arsenal: Arsenal, code: string): { weapon: number; tree: Tree } | null {
  const weapon = arsenal.weapons.findIndex((w) => w.id === code.slice(0, ID))
  if (weapon < 0) return null
  const tree: Tree = {}
  // Open branch at each depth: slots available and where to write.
  const branch: Array<{ slots: Slot[]; into: Tree } | undefined> = [{ slots: arsenal.weapons[weapon]!.slots ?? [], into: tree }]
  const size = ID + 2
  for (let at = ID; at + size <= code.length; at += size) {
    const depth = parseInt(code[at]!, 36)
    const slot = parseInt(code[at + 1]!, 36)
    const id = code.slice(at + 2, at + size)
    const parent = branch[depth]
    branch.length = Math.min(branch.length, depth + 1)
    branch[depth + 1] = undefined
    const list = parent?.slots[slot]?.list
    const part = list === undefined ? undefined : arsenal.lists[list]!.find((p) => arsenal.parts[p]!.id === id)
    if (!parent || part === undefined || parent.into[slot]) continue
    const children: Tree = {}
    parent.into[slot] = [part, children]
    branch[depth + 1] = { slots: arsenal.parts[part]!.slots ?? [], into: children }
  }
  return { weapon, tree }
}
