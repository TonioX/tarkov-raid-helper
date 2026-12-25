import { hasTrader, type Situation } from './availability.ts'
import type { HideoutUse } from './needs.ts'
import type { Station, StationLevel } from './types.ts'

/** Station slug -> level built. */
export type HideoutLevels = Record<string, number>

const isFree = (l: StationLevel) =>
  !l.items.length && !l.stations.length && !l.traders.length && !l.skills.length

/** Levels every player starts with, such as the first one of the stash. */
export function startLevel(station: Station): number {
  const first = station.levels.findIndex((l) => !isFree(l))
  return first < 0 ? station.levels.length : first
}

export const builtLevel = (station: Station, levels: HideoutLevels): number =>
  Math.min(station.levels.length, Math.max(startLevel(station), Math.floor(levels[station.slug] ?? 0)))

export function countLevels(stations: Station[], levels: HideoutLevels) {
  return {
    built: stations.reduce((sum, s) => sum + builtLevel(s, levels), 0),
    total: stations.reduce((sum, s) => sum + s.levels.length, 0),
  }
}

/** What the next level asks besides items. Skills are listed but not tracked, so never blocking. */
export function nextLevel(station: Station, stations: Station[], levels: HideoutLevels, now: Situation) {
  const level = builtLevel(station, levels) + 1
  const plan = station.levels[level - 1]
  if (!plan) return null
  const needed = plan.stations.flatMap((r) => {
    const other = stations.find((s) => s.slug === r.station)
    return other ? [{ station: other, level: r.level, met: builtLevel(other, levels) >= r.level }] : []
  })
  const traders = plan.traders.map((r) => ({ ...r, met: hasTrader(now, r) }))
  return { level, plan, stations: needed, traders, ready: [...needed, ...traders].every((r) => r.met) }
}

/** Items of every level still to build. */
export function hideoutNeeds(station: Station, levels: HideoutLevels): HideoutUse[] {
  const built = builtLevel(station, levels)
  return station.levels.slice(built).flatMap((plan, i) => plan.items.map((r): HideoutUse => ({
    station, level: built + i + 1, kind: 'upgrade', items: [r.item], count: r.count, foundInRaid: r.foundInRaid ?? false,
  })))
}
