import { ANY_MAP, statusOf, type Progress, type Status } from './filter.ts'
import type { Objective, Quest, Spot } from './types.ts'

export interface PlacedSpot {
  quest: Quest
  objective: Objective
  spot: Spot
  /** Rank of the objective in the quest sheet. */
  rank: number
  status: Status
}

/** Raid objectives with no map: they progress wherever you play. */
const ANYWHERE = new Set(['shoot', 'extract', 'experience', 'useItem'])

export const isAnywhere = (o: Objective): boolean => !o.maps.length && ANYWHERE.has(o.type)

export const objectivesOn = (quest: Quest, map: string): Objective[] =>
  quest.objectives.filter((o) => (map === ANY_MAP ? isAnywhere(o) : o.maps.includes(map)))

export const spotsOn = (quests: Quest[], map: string, progress: Progress): PlacedSpot[] =>
  quests.flatMap((quest) => quest.objectives.flatMap((objective, i) =>
    (objective.spots ?? []).filter((s) => s.map === map).map((spot) => (
      { quest, objective, spot, rank: i + 1, status: statusOf(progress, quest) }))))
