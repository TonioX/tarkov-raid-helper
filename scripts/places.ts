/* Memory of where quest items lie. The source sometimes loses places it used to
   give (29/12/2026: 303 down to 98), so a missing place proves nothing. */
type Raw = any
type Place = [x: number, y: number, z: number]
/** Objective id -> map id -> places. */
export type Places = Record<string, Record<string, Place[]>>

/** Two places closer than this, in meters, are the same one. */
const SAME = 2
/** An item only seen farther than this from all its known places was moved. */
const AREA = 100
const distance = (a: Place, b: Place) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

const objectivesOf = (tasks: Raw): Raw[] => Object.values<Raw>(tasks).flatMap((t) => t.objectives ?? [])
const sorted = <T>(o: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))

/** Adds what the source gives today. Places all far from the known ones mean the item was moved. */
export function rememberPlaces(known: Places, tasks: Raw): Places {
  const out: Places = { ...known }
  for (const o of objectivesOf(tasks)) {
    const now: Array<[string, Place]> = (o.possibleLocations ?? [])
      .flatMap((l: Raw) => l.positions.map((p: Raw) => [l.map, [p.x, p.y, p.z]]))
    const before = known[o.id] ?? {}
    const isWithin = (reach: number) => ([map, place]: [string, Place]) => !!before[map]?.some((b) => distance(b, place) < reach)
    const isKnown = isWithin(SAME)
    if (!now.length) continue
    const merged: Record<string, Place[]> = now.some(isWithin(AREA)) ? structuredClone(before) : {}
    for (const [map, place] of now) {
      const list = merged[map] ??= []
      // Neighbours are close to each other on purpose: only an exact repeat is dropped.
      if (!isKnown([map, place]) && !list.some((b) => String(b) === String(place))) list.push(place)
    }
    out[o.id] = sorted(merged)
  }
  return sorted(out)
}

/** The tasks with every known place of their quest items, and the maps they are on. */
export function withPlaces(tasks: Raw, places: Places): Raw {
  const complete = (o: Raw) => {
    const maps = places[o.id]
    return maps ? {
      ...o,
      // Losing its places, an objective loses its map too.
      maps: [...new Set([...(o.maps ?? []), ...Object.keys(maps)])],
      possibleLocations: Object.entries(maps).map(([map, list]) => ({ map, positions: list.map(([x, y, z]) => ({ x, y, z })) })),
    } : o
  }
  return Object.fromEntries(Object.entries<Raw>(tasks).map(([id, t]) => [id, { ...t, objectives: t.objectives?.map(complete) }]))
}

export const countPlaces = (places: Places): number =>
  Object.values(places).flatMap((maps) => Object.values(maps)).reduce((sum, list) => sum + list.length, 0)
