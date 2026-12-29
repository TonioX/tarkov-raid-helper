/* Ways out of a map. Places, costs and translated names come from tarkov.dev,
   conditions from the wiki, which also tells the exits still in the game. */
import { within, type Bounds } from '../src/domain/geometry.ts'
import type { Exit, ExitNeed, Spot } from '../src/domain/types.ts'
import { MAP_VARIANTS } from './config.ts'
import { plain, section } from './wiki.ts'

type Raw = any
type Side = 'pmc' | 'scav'

export interface WikiExit {
  sides: Side[]
  /** Sides for which the exit is sometimes closed. */
  uncertain: Side[]
  needs: ExitNeed[]
  /** English names of the keys. */
  keys: string[]
}
/** Map slug -> simplified exit name -> what the wiki says. */
export type WikiExits = Record<string, Record<string, WikiExit>>

export const exitKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

const NEEDS: Array<[ExitNeed, RegExp]> = [
  ['flare', /shoot a green flare/i],
  ['signal', /green flares?\s*=\s*open/i],
  ['coop', /\[\[Scav\]\] \+ PMC/i],
  ['vehicle', /maximum of 4 players/i],
  ['climb', /\[\[Red Rebel/i],
  ['noBackpack', /\bno \[\[backpacks?\b/i],
  ['switch', /\blever\b|\bpower\b|open the gate|sink the water/i],
]

/** Rows of the "Extractions" table of a map's page. */
export function exitsFromWiki(text: string): Record<string, WikiExit> {
  const [head = '', ...rows] = section(text, 'Extractions').join('\n').split(/^\|-.*$/m)
  const columns = head.split('\n').filter((l) => l.startsWith('!')).map((l) => l.slice(1).trim())
  const out: Record<string, WikiExit> = {}
  for (const row of rows) {
    const cells = row.replace(/^\|\}[\s\S]*/m, '').split(/^[|!]/m).slice(1).map((c) => c.replace(/^\s*style="[^"]*"\s*\|/, ''))
    const cell = (name: string) => cells[columns.indexOf(name)]?.trim() ?? ''
    const name = exitKey(plain(cell('Name')))
    if (!name || /does currently not work/i.test(cell('Name'))) continue
    const faction = cell('Faction')
    // Maps without this column are not open to scavs.
    const sides: Side[] = /all/i.test(faction) ? ['pmc', 'scav'] : /scav/i.test(faction) ? ['scav'] : ['pmc']
    const always = plain(cell('Always available'))
    const bySide = /(PMC|Scav):/.test(always)
    const needed = cell('Requirements')
    const keys = [...needed.matchAll(/(?:link=|\[\[)([^|\]:]+ key(?:card)?)(?=[|\]])/g)].map((m) => m[1]!)
    const needs = NEEDS.filter(([, pattern]) => pattern.test(needed)).map(([need]) => need)
    if (/after raid start/i.test(needed)) needs.push('late')
    out[name] = {
      sides,
      uncertain: sides.filter((s) => (bySide ? new RegExp(`${s}:\\s*✘`, 'i').test(always) : always.includes('✘'))),
      needs,
      keys: [...new Set(keys)],
    }
  }
  return out
}

/** Exits really on the map: the source also lists a few of its neighbours. */
const MARGIN = 20

export interface ExitContext {
  /** Every raw map by slug. */
  maps: Map<string, Raw>
  bounds: Record<string, Bounds | undefined>
  wiki: WikiExits
  /** Translated name, then English name. */
  name: (key: string) => string
  english: (key: string) => string
  mapName: (id: string) => string | undefined
  toSpot: (mapId: string, position: Raw, outline?: Raw[]) => Spot
  /** Id kept in the items of the site, or nothing when the item is unknown. */
  item: (id: string) => string | undefined
  itemByName: (english: string) => string | undefined
}

export function exitsOf(map: Raw, c: ExitContext): Exit[] {
  const slug: string = map.normalizedName
  const bounds = c.bounds[slug]
  if (!bounds) return []
  const base = MAP_VARIANTS[slug] ?? slug
  const listed = c.wiki[base] ?? {}
  const checked = Object.keys(listed).length > 0
  const distance = (a: Raw, b: Raw) => Math.hypot(a.x - b.x, a.z - b.z)
  /** The variants of a map come without sides: read them on the base map. */
  const sideOf = (e: Raw): Exit['side'] => e.faction ?? (c.maps.get(base)?.extracts ?? [])
    .filter((o: Raw) => o.name === e.name && o.faction)
    .sort((a: Raw, b: Raw) => distance(a.position, e.position) - distance(b.position, e.position))[0]?.faction ?? 'pmc'

  const extracts = (map.extracts ?? []).filter((e: Raw) => e.position)
  const exits = extracts.flatMap((e: Raw): Exit[] => {
    const key = exitKey(c.english(e.name))
    const known = listed[key]
    const { x, z } = e.position
    if (!within(bounds, x, z, known ? MARGIN : 0)) return []
    let side = sideOf(e)
    // One entry for an exit the wiki opens to both sides, instead of one each.
    if (known?.sides.length === 2 && !extracts.some((o: Raw) => o !== e && exitKey(c.english(o.name)) === key)) side = 'shared'
    const uncertain = known?.uncertain.some((s) => side === 'shared' || s === side)
    const paid = e.transferItem && c.item(e.transferItem.item)
    const keys = (known?.keys ?? []).map(c.itemByName).filter((id) => id !== undefined && id !== paid) as string[]
    const needs = (known?.needs ?? []).filter((n) => n !== 'signal' || uncertain)
    return [{
      name: c.name(e.name),
      side,
      spot: c.toSpot(map.id, e.position, e.outline),
      ...(paid && { cost: { item: paid, count: e.transferItem.count } }),
      ...(keys.length && { keys }),
      ...(needs.length && { needs }),
      ...(uncertain && { uncertain: true as const }),
      ...(checked && !known && { unlisted: true as const }),
    }]
  })
  const transits = (map.transits ?? []).flatMap((t: Raw): Exit[] => {
    const name = c.mapName(t.map)
    if (!name || !t.position || !within(bounds, t.position.x, t.position.z, MARGIN)) return []
    return [{ name, side: 'transit', spot: c.toSpot(map.id, t.position, t.outline) }]
  })
  // The order of the source changes from one download to the next.
  const rank = (e: Exit) => `${e.side} ${e.name} ${e.spot.x} ${e.spot.z}`
  return [...exits, ...transits].sort((a, b) => (rank(a) < rank(b) ? -1 : 1))
}
