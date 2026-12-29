/* Where bosses and their guards appear, from tarkov.dev's PvE data. */
import { within, type Bounds } from '../src/domain/geometry.ts'
import type { BossZone, ZoneBoss } from '../src/domain/types.ts'
import { ORDINARY_MOBS } from './config.ts'

type Raw = any

/** Exits and spawns may lie just past the edge of the drawing. */
const MARGIN = 20
/** Spawn times above this are the game's way to say "when something happens". */
const NEVER = 9999
/** Only met at night, according to the wiki. */
const NIGHT = new Set(['cultist-priest'])
/** Goes from one map to another every few hours, according to the wiki. */
const WANDERER = 'knight'

export interface BossContext {
  mobs: Record<string, Raw>
  bounds: Bounds | undefined
  name: (key: string) => string
  english: (key: string) => string
}

/** Names the source could not translate are bits of game code: "1BD1PortAmbush1". */
const isCode = (name: string) => /\d|_|[a-z][A-Z]/.test(name)
const round = (n: number) => Math.round(n * 10) / 10
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

function guardsOf(entries: Raw[], c: BossContext): ZoneBoss['guards'] {
  const guards = new Map<string, { name: string; min: number; max: number }>()
  for (const { escorts } of entries) {
    for (const e of escorts ?? []) {
      const counts = (e.amount ?? []).map((a: Raw) => a.count as number)
      const mob = c.mobs[e.mob]
      if (!mob || !counts.length || Math.max(...counts) === 0) continue
      const name = oneLine(c.name(mob.name))
      const known = guards.get(name)
      guards.set(name, {
        name,
        min: Math.min(known?.min ?? Infinity, ...counts),
        max: Math.max(known?.max ?? 0, ...counts),
      })
    }
  }
  return guards.size ? [...guards.values()] : undefined
}

export function bossZonesOf(map: Raw, c: BossContext): BossZone[] {
  if (!c.bounds) return []
  const bounds = c.bounds
  const zones = new Map<string, { location: Raw; entries: Map<string, Array<{ boss: Raw; share: number }>> }>()
  const total = new Map<string, number>()
  for (const boss of map.bosses ?? []) {
    const mob = c.mobs[boss.mob]
    if (!mob || ORDINARY_MOBS.has(mob.normalizedName)) continue
    total.set(boss.mob, Math.max(total.get(boss.mob) ?? 0, boss.spawnChance))
    for (const location of boss.spawnLocations ?? []) {
      // Neither a place nor a hint: the boss may be anywhere.
      if (/any scav spawn/i.test(c.english(location.name))) continue
      const zone = zones.get(location.spawnKey) ?? { location, entries: new Map() }
      zone.entries.set(boss.mob, [...zone.entries.get(boss.mob) ?? [], { boss, share: location.chance }])
      zones.set(location.spawnKey, zone)
    }
  }
  return [...zones.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, { location, entries }]) => {
    const places = (location.positions ?? [])
      .filter((p: Raw) => within(bounds, p.x, p.z, MARGIN))
      .map((p: Raw): [number, number, number] => [round(p.x), round(p.y), round(p.z)])
      .sort((a: number[], b: number[]) => a[0]! - b[0]! || a[2]! - b[2]!)
    if (!places.length) return []
    const bosses = [...entries.entries()].map(([id, list]): ZoneBoss => {
      const mob = c.mobs[id]
      const chance = Math.max(...list.map((e) => e.boss.spawnChance * e.share))
      const isEvent = (e: Raw) => !!e.boss.spawnTrigger || e.boss.spawnTime >= NEVER
      const triggered = list.every(isEvent)
      const delay = Math.round(Math.min(...list.filter((e) => triggered || !isEvent(e)).map((e) => e.boss.spawnTime)) / 60)
      const guards = guardsOf(list.map((e) => e.boss), c)
      return {
        name: oneLine(c.name(mob.name)),
        image: mob.imagePortraitLink,
        chance: Math.round(chance * 100) / 100,
        ...(total.get(id)! - chance > 0.005 && { total: total.get(id)! }),
        ...(list.length > 1 && { groups: list.length }),
        ...(guards && { guards }),
        ...(!triggered && delay > 0 && { delay }),
        ...((triggered || (delay > 0 && list.some(isEvent))) && { triggered: true as const }),
        ...(NIGHT.has(mob.normalizedName) && { night: true as const }),
        ...(mob.normalizedName === WANDERER && !triggered && { wanders: true as const }),
      }
    }).sort((a, b) => b.chance - a.chance || (a.name < b.name ? -1 : 1))
    const name = oneLine(c.name(location.name))
    // "First Floor" is the ground level here: the marker already tells the floor.
    const useful = !isCode(name) && !/\bfloor$/i.test(c.english(location.name)) && !bosses.some((b) => b.name === name)
    return [{ ...(useful && { name }), places, bosses }]
  })
}
