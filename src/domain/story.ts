import type { Chapter, Ending, Objective, Quest, StoryGroup, StoryStep } from './types.ts'

/** Step ids ticked by the player, plus the marks made by `followMark` and `endingMark`. */
export type StoryMarks = Record<string, true>

export const ENDINGS: Ending[] = ['savior', 'debtor', 'survivor', 'fallen']

/** The player is on this chapter, even with nothing ticked yet. */
export const followMark = (chapter: Chapter) => `chapter:${chapter.slug}`
/** The ending the player aims for: the other branches are left out. */
export const endingMark = (ending: Ending) => `ending:${ending}`

export const stepsOf = (chapter: Chapter): StoryStep[] => chapter.groups.flatMap((g) => g.steps)

export interface ChapterState {
  chapter: Chapter
  followed: boolean
  ending?: Ending
  /** Steps done, whether ticked or deduced. */
  done: Set<string>
  /** Steps that are only the sum of their details. */
  sums: Map<string, StoryStep[]>
  /** Branches that lead to another ending. */
  discarded: Set<StoryGroup>
  /** Groups that count: the common ones, and the branches taken. */
  counted: Set<StoryGroup>
  completed: number
  total: number
  finished: boolean
}

/** Where the player stands in a chapter. Optional steps never count. */
export function chapterState(chapter: Chapter, marks: StoryMarks): ChapterState {
  const all = stepsOf(chapter)
  const sums = new Map<string, StoryStep[]>()
  for (const s of all) if (s.parent && !s.optional) sums.set(s.parent, [...(sums.get(s.parent) ?? []), s])
  const byId = new Map(all.map((s) => [s.id, s]))
  const isDone = (s: StoryStep): boolean => {
    const parts = sums.get(s.id)
    return Boolean(s.auto) || (parts ? parts.every((p) => isDone(byId.get(p.id)!)) : marks[s.id] === true)
  }
  const done = new Set(all.filter(isDone).map((s) => s.id))

  const ending = ENDINGS.find((e) => marks[endingMark(e)] && chapter.groups.some((g) => g.endings?.includes(e)))
  const entered = (g: StoryGroup) => g.steps.some((s) => marks[s.id])
  const discarded = new Set(chapter.groups.filter((g) => ending && g.endings && !g.endings.includes(ending) && !entered(g)))
  const counted = new Set(chapter.groups.filter((g) =>
    !g.branch || entered(g) || (ending && g.endings?.includes(ending) && !g.condition)))
  const required = [...counted].flatMap((g) => g.steps).filter((s) => !s.optional && !sums.has(s.id))
  const completed = required.filter((s) => done.has(s.id)).length
  const followed = marks[followMark(chapter)] === true || all.some((s) => marks[s.id])
  return {
    chapter, followed, ending, done, sums, discarded, counted, completed, total: required.length,
    finished: followed && completed === required.length,
  }
}

/** How many required steps count as "next": some of them can be done in any order. */
export const AHEAD = 5

/** The next required steps, with their optional details. */
export function nextSteps({ counted, done, sums }: ChapterState): StoryStep[] {
  const steps = [...counted].flatMap((g) => g.steps)
  const required = steps.filter((s) => !s.optional && !sums.has(s.id) && !done.has(s.id)).slice(0, AHEAD)
  const near = new Set(required.flatMap((s) => [s.id, s.parent]))
  // A last optional step without a parent goes with the step before it.
  let before: string | undefined
  return steps.filter((s) => {
    if (!s.optional) { before = s.id; return required.includes(s) }
    return !done.has(s.id) && near.has(s.parent ?? before)
  })
}

/** Everything still asked by the branches taken. */
export const leftSteps = ({ counted, done, sums }: ChapterState): StoryStep[] =>
  [...counted].flatMap((g) => g.steps).filter((s) => !done.has(s.id) && !sums.has(s.id))

/** Start of the slug of a chapter shown as a quest. */
export const CHAPTER = 'histoire-'

export const asQuest = (chapter: Chapter, objectives: Objective[]): Quest => ({
  id: followMark(chapter), slug: `${CHAPTER}${chapter.slug}`, chapter: chapter.slug,
  name: chapter.name, altName: chapter.altName, trader: '', wiki: chapter.wiki, level: 0, faction: 'Any',
  maps: [...new Set(objectives.flatMap((o) => o.maps))],
  requires: [], traderReqs: [], objectives, fails: [],
  rewards: { xp: 0, standing: [], items: [], offers: [], crafts: [], skills: [], traders: [] },
})

/** Lets the chapters go wherever quests do: maps, raid, items. */
export function asQuests(states: ChapterState[], steps: 'next' | 'left'): Quest[] {
  return states.flatMap((state): Quest[] => {
    const objectives: Objective[] = steps === 'next' ? nextSteps(state) : leftSteps(state)
    return objectives.length ? [asQuest(state.chapter, objectives)] : []
  })
}

export interface StoryLocks {
  /** Traders the story has not introduced yet. */
  traders: Set<string>
  /** Steps left to do in the chapters the player follows. */
  steps: Set<string>
}
export const NO_LOCKS: StoryLocks = { traders: new Set(), steps: new Set() }

/** What the story still holds back. A chapter never followed here tells nothing, so it locks nothing. */
export function locksOf(chapters: Chapter[], marks: StoryMarks): StoryLocks {
  const states = chapters.map((c) => chapterState(c, marks)).filter((s) => s.followed)
  const left = states.flatMap((s) => stepsOf(s.chapter).filter((step) => !s.done.has(step.id)))
  return {
    traders: new Set(left.flatMap((s) => s.opens?.traders ?? [])),
    steps: new Set(left.map((s) => s.id)),
  }
}

/** Ids to tick for a step: itself, or its details. */
export const ticksOf = ({ sums }: ChapterState, step: StoryStep): string[] =>
  sums.get(step.id)?.map((s) => s.id) ?? [step.id]

/** Required steps up to this one, among the groups that count. */
export function ticksUpTo(state: ChapterState, step: StoryStep): string[] {
  const own = state.chapter.groups.find((g) => g.steps.includes(step))
  const steps = state.chapter.groups.filter((g) => state.counted.has(g) || g === own).flatMap((g) => g.steps)
  const last = ticksOf(state, step)
  return [...new Set([...steps.slice(0, steps.indexOf(step)).filter((s) => !s.optional && !state.sums.has(s.id)).map((s) => s.id), ...last])]
    .filter((id) => !state.done.has(id))
}

/** Steps the player ticked, among those that still exist. */
export const countStory = (chapters: Chapter[], marks: StoryMarks): number =>
  chapters.flatMap(stepsOf).filter((s) => marks[s.id]).length
