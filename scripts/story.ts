/* The story chapters, read from the wiki and completed with TarkovTracker's data.
   - the wiki: every step, in order, with the branches and the endings.
   - TarkovTracker: game ids, places, and what each step unlocks. It only knows part of the steps.
   Everything here is pure: the downloads are in build-story.ts. */
import { countIn, likeness, mapsIn, pairs, slugOf, typeOf, type Index } from './corrections.ts'
import { field, linksOf, plain, section } from './wiki.ts'
import type { Ending } from '../src/domain/types.ts'

type Raw = any

export interface RawStep {
  /** Kept from one night to the next: the player's progress hangs on it. */
  id: string
  text: string
  type: string
  optional?: true
  /** The step this one details. */
  parent?: string
  count?: number
  items?: string[]
  questItem?: string
  requiredKeys?: string[][]
  foundInRaid?: true
  maps: string[]
  possibleLocations?: Raw[]
  /** Done by every player during the tutorial. */
  auto?: true
  /** Maps and traders it unlocks, by id. */
  opens?: { maps: string[]; traders: string[] }
  /** Steps that necessarily come before, for the ones that unlock something. */
  before?: string[]
}
export interface RawGroup {
  title?: string
  condition?: string
  /** Only for the players who made that choice. */
  branch?: true
  endings?: Ending[]
  steps: RawStep[]
}
export interface RawChapter {
  slug: string
  name: string
  wiki: string
  /** How to start it. */
  start: string[]
  after: string[]
  groups: RawGroup[]
}
/** How a map enters the location screen, when a story step is not enough to tell. Quests by wiki title. */
export interface RawAccess { quest?: string; transitQuest?: string; transitChapter?: string; transitOnly?: true }
export interface Story {
  chapters: RawChapter[]
  access: Record<string, RawAccess>
  /** Wiki title of a trader's quest -> the story step it waits for. */
  quests: Record<string, { chapter: string; step?: string; text: string }>
}

const ENDINGS: Ending[] = ['savior', 'debtor', 'survivor', 'fallen']
const isBranch = (text: string | undefined) => /^(If|Only if|After)\b/.test(text ?? '')

interface Line { text: string; raw: string; depth: number; optional: boolean }
interface LineGroup extends Omit<RawGroup, 'steps'> { lines: Line[] }

/** Steps of a page, grouped under its titles and its bold conditions. */
export function readSteps(page: string): LineGroup[] {
  const groups: LineGroup[] = []
  let heading: Pick<LineGroup, 'title' | 'endings'> = {}
  const open = (condition?: string) => {
    const branch = isBranch(heading.title) || isBranch(condition)
    groups.push({
      ...heading, ...(condition && { condition }), ...(branch && { branch: true as const }), lines: [],
    })
  }
  open()
  for (const raw of section(page, 'Objectives')) {
    const title = raw.match(/^===\s*(.+?)\s*===\s*$/)?.[1]
    if (title) {
      const endings = ENDINGS.filter((e) => new RegExp(`File:${e} icon`, 'i').test(title))
      heading = {
        title: plain(title.replace(/\[\[File:[^\]]*\]\]/g, '')),
        ...(endings.length > 0 && endings.length < ENDINGS.length && { endings }),
      }
      open()
    } else if (/^'''/.test(raw)) open(plain(raw))
    else if (/^<hr/.test(raw)) open()
    else if (/^\*/.test(raw)) {
      const text = plain(raw)
      if (!text) continue
      groups.at(-1)!.lines.push({
        raw, depth: raw.match(/^\*+/)![0].length,
        optional: /^\(Optional\)/.test(text), text: text.replace(/^\(Optional\)\s*/, ''),
      })
    }
  }
  return groups.filter((g) => g.lines.length)
}

const MONEY: Array<[RegExp, string]> = [[/\bRUB\b/, 'Roubles'], [/\bUSD\b/, 'Dollars'], [/\bEUR\b/, 'Euros']]

/** More precise than for the traders' quests: a story step is often a talk or a reading. */
function storyType(text: string, item: { quest: boolean } | undefined): string {
  if (/^(Talk|Ask|Tell|Report|Contact|Visit|Inform|Confirm|Negotiate|Interrogate|Wait)\b/.test(text)) return 'dialogue'
  if (/^Locate and obtain\b/.test(text)) return item?.quest ? 'findQuestItem' : 'findItem'
  if (/^(Repair|Restore|Install)\b/.test(text) && item) return item.quest ? 'plantQuestItem' : 'plantItem'
  return typeOf(text, item)
}

interface Context {
  index: Index
  isKey: (id: string) => boolean
}

function toStep(line: Line, known: Raw | undefined, { index, isKey }: Context): Omit<RawStep, 'id'> {
  // The game's own text is only better when it says how much.
  const text = known && /\d/.test(known.description) && !/\d/.test(line.text) ? known.description as string : line.text
  const links = linksOf(line.raw)
  const items = links.map(index.item).filter((x) => x !== undefined)
  const money = MONEY.find(([sign]) => sign.test(text))
  const item = money ? index.item(money[1]) : items.find((i) => !i.ids.every(isKey)) ?? items[0]
  const type = storyType(text, item)
  const count = countIn(text.replace(/\bany (?=\d)/, ''))
  const takesItem = ['giveItem', 'findItem', 'plantItem', 'giveQuestItem', 'findQuestItem', 'plantQuestItem'].includes(type)
  const keys = takesItem ? [] : items.filter((i) => !i.quest && i.ids.every(isKey)).map((i) => i.ids)
  const places: Raw[] = known?.possibleLocations ?? []
  // "the icebreaker" points to the map just as "Icebreaker" does.
  const linked = links.flatMap((l) => [...index.maps].filter(([name]) => name.toLowerCase() === l.toLowerCase() && name !== l).map(([, id]) => id))
  const maps = new Set([...places.map((l) => l.map.id as string), ...mapsIn(text, index.maps).map((m) => index.maps.get(m)!), ...linked])
  return {
    text,
    type,
    ...(line.optional && { optional: true as const }),
    ...(count && { count }),
    ...(takesItem && item && (item.quest ? { questItem: item.ids[0]! } : { items: item.ids })),
    ...(keys.length > 0 && { requiredKeys: keys }),
    ...(/\bin raid\b/i.test(text) && takesItem && { foundInRaid: true as const }),
    maps: [...maps],
    ...(places.length > 0 && { possibleLocations: places.map((l) => ({ map: l.map.id, positions: l.positions })) }),
    ...(known?.completionPolicy === 'tutorial' && { auto: true as const }),
  }
}

export interface ChapterPage { title: string; page: string }

const WIKI = 'https://escapefromtarkov.fandom.com/wiki/'
const bare = (title: string) => title.replace(/ \(story chapter\)$/, '')
export const chapterSlug = (title: string) => slugOf(bare(title))

/** Ids first come from the last run, so that a reworded step keeps its tick, then from the game. */
function idsFor(slug: string, lines: Line[], found: Map<Line, Raw>, before: RawChapter | undefined, index: Index): Map<Line, string> {
  const old = before?.groups.flatMap((g) => g.steps) ?? []
  const ids = new Map<Line, string>()
  const taken = new Set<string>()
  const give = (line: Line, id: string) => { ids.set(line, id); taken.add(id) }
  for (const line of lines) {
    const same = old.find((s) => !taken.has(s.id) && (s.text === line.text || s.text === found.get(line)?.description))
    if (same) give(line, same.id)
  }
  const alike = pairs(lines.filter((l) => !ids.has(l)), old.filter((s) => !taken.has(s.id)), (l, s) => likeness(l.text, s.text, index.maps), 0.7)
  for (const [line, step] of alike) give(line, step.id)
  for (const line of lines) {
    if (ids.has(line)) continue
    const game = found.get(line)?.id as string | undefined
    if (game && !taken.has(game)) give(line, game)
    else {
      const base = `wiki:${slug}:${slugOf(line.text).slice(0, 48)}`
      let id = base
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
      give(line, id)
    }
  }
  return ids
}

export function chapterFrom({ title, page }: ChapterPage, tracked: Raw | undefined, before: RawChapter | undefined, context: Context): RawChapter {
  const { index } = context
  const slug = chapterSlug(title)
  const read = readSteps(page)
  const lines = read.flatMap((g) => g.lines)
  if (!lines.length) throw new Error(`${title} : aucune étape lue.`)
  const known: Raw[] = Object.values(tracked?.objectives ?? {})
  // Maps weigh in here: "Visit Customs" and "Visit Woods" are only told apart by them.
  const score = (l: Line, o: Raw) => {
    const [here, there] = [mapsIn(l.text, index.maps), mapsIn(o.description, index.maps)]
    return likeness(l.text, o.description, index.maps) - (here.join() === there.join() ? 0 : 0.3)
  }
  const found = pairs<Line, Raw>(lines, known, score, 0.55)
  const rest = pairs<Line, Raw>(lines.filter((l) => !found.has(l)), known.filter((o) => ![...found.values()].includes(o)), score, 0.4)
  for (const [line, o] of rest) found.set(line, o)
  const ids = idsFor(slug, lines, found, before, index)

  const groups = read.map(({ lines: own, ...group }): RawGroup => {
    const trail: string[] = []
    return {
      ...group,
      steps: own.map((line) => {
        const id = ids.get(line)!
        trail.length = Math.min(trail.length, line.depth - 1)
        const parent = trail.at(-1)
        trail.push(id)
        return { id, ...toStep(line, found.get(line), context), ...(parent && { parent }) }
      }),
    }
  })

  // What a step unlocks, and what had to be done to get there.
  const steps = groups.flatMap((g) => g.steps)
  const stageOf = new Map([...found].map(([line, o]) => [ids.get(line)!, o.sourceQuestId as string]))
  const openers = new Map<string, RawStep>()
  for (const [line, o] of found) {
    const unlocks: Raw[] = o.unlocks ?? []
    if (!unlocks.length) continue
    const step = steps.find((s) => s.id === ids.get(line))!
    const of = (type: string) => unlocks.filter((u) => u.type === type).map((u) => u.id as string)
    step.opens = { maps: of('map'), traders: of('trader') }
    for (const id of [...step.opens.maps, ...step.opens.traders]) openers.set(id, step)
  }
  const lost = known.filter((o) => o.unlocks?.length && ![...found.values()].includes(o))
  if (lost.length) throw new Error(`${title} : étapes de déblocage introuvables sur le wiki : ${lost.map((o) => o.description).join(', ')}`)

  const named = (text: string) => [
    ...mapsIn(text.replace(/\bto (?=[A-Z])/g, ''), index.maps).map((m) => index.maps.get(m)!),
    ...[...index.traders].filter(([name]) => text.includes(name)).map(([, id]) => id),
  ]
  const collect = (step: RawStep, into: Set<string>) => {
    const upTo = steps.indexOf(step)
    const stage = steps.filter((s, i) => i <= upTo && !s.optional && stageOf.get(s.id) === stageOf.get(step.id))
    for (const s of stage) {
      if (into.has(s.id)) continue
      into.add(s.id)
      for (const id of named(s.text)) {
        const opener = openers.get(id)
        if (opener && !into.has(opener.id)) collect(opener, into)
      }
    }
  }
  for (const step of new Set(openers.values())) {
    const all = new Set<string>()
    collect(step, all)
    all.delete(step.id)
    step.before = steps.filter((s) => all.has(s.id) && !s.auto).map((s) => s.id)
  }

  const required = section(page, 'Requirements').filter((l) => l.trim() && !/^(File:|<|\{\{)/.test(l)).map(plain).filter(Boolean)
  return {
    slug,
    name: bare(title),
    wiki: WIKI + encodeURIComponent(title.replace(/ /g, '_')),
    start: required.length ? required : tracked?.activation?.summary ? [tracked.activation.summary] : [],
    after: linksOf(field(page, 'previous')).map(chapterSlug),
    groups,
  }
}

/** The notes of a map's page say how it is reached. */
export function accessFrom(page: string): RawAccess | undefined {
  const notes = section(page, 'Notes').join('\n')
  const quest = notes.match(/Direct access[^\n]*upon completing the quest(?:line)? \[\[([^\]|]+)/)?.[1]
  const first = notes.match(/initially only be entered through \[\[Transits[^\n]*after unlocking it in the (quest|story chapter) \[\[([^\]|]+)/)
  if (/can only be entered [^\n.]*through \[\[Transits/.test(notes)) return { transitOnly: true }
  if (!quest && !first) return undefined
  return {
    ...(quest && { quest }),
    ...(first?.[1] === 'quest' && { transitQuest: first[2]! }),
    ...(first?.[1] === 'story chapter' && { transitChapter: chapterSlug(first[2]!) }),
  }
}

/** Same moment, told with other words by the trader's quest. */
const SAME_MOMENT: Array<[RegExp, RegExp]> = [
  [/^Hand over the hard drives from compartment C-1/, /^Ask Mechanic for help decoding the hard drives/],
]

/** The story step a trader's quest waits for, from the requirements of its page. */
export function waitsFor(page: string, chapters: RawChapter[], index: Index): Story['quests'][string] | undefined {
  for (const line of section(page, 'Requirements')) {
    const titles = linksOf(line).map(chapterSlug)
    const chapter = chapters.find((c) => titles.includes(c.slug) && /story chapter/.test(line))
    if (!chapter) continue
    const text = plain(line).replace(/ in the .+ story chapter\.?$/, '')
    const steps = chapter.groups.flatMap((g) => g.steps)
    const alias = SAME_MOMENT.find(([asked]) => asked.test(text))?.[1]
    const step = alias ? steps.find((s) => alias.test(s.text))
      : steps.map((s) => ({ s, score: likeness(text, s.text, index.maps) })).filter((x) => x.score >= 0.7).sort((a, b) => b.score - a.score)[0]?.s
    return { chapter: chapter.slug, ...(step && { step: step.id }), text }
  }
  return undefined
}
