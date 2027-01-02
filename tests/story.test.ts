import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Index } from '../scripts/corrections.ts'
import { accessFrom, chapterFrom, readSteps, waitsFor } from '../scripts/story.ts'
import geometries from '../src/data/map-geometry.json'
import { hasCount, hasMet, hasStory, isAvailable, isMapOpen, situation } from '../src/domain/availability.ts'
import { buildGraph } from '../src/domain/graph.ts'
import { suggestQuests } from '../src/domain/raid.ts'
import {
  asQuests, chapterState, endingMark, followMark, leftSteps, locksOf, nextSteps, stepsOf, ticksUpTo, type StoryMarks,
} from '../src/domain/story.ts'
import type { Chapter, Dataset, GameMap, Quest, StoryStep } from '../src/domain/types.ts'

const index: Index = {
  maps: new Map([['Customs', 'm-customs'], ['Interchange', 'm-inter'], ['Woods', 'm-woods'], ['Icebreaker', 'm-ice']]),
  traders: new Map([['Ragman', 't-ragman'], ['Skier', 't-skier'], ['Mechanic', 't-mecha']]),
  item: (title) => (({
    Toolset: { ids: ['toolset'], quest: false }, Roubles: { ids: ['rub'], quest: false },
    'Room key': { ids: ['key'], quest: false }, 'Old letter': { ids: ['letter'], quest: true },
  }) as Record<string, { ids: string[]; quest: boolean }>)[title],
}
const context = { index, isKey: (id: string) => id === 'key' }

const PAGE = `{{Infobox quest
|previous        =[[Falling Skies]]
}}
==Requirements==
Ask [[Mechanic]] about it.
<li style="display: inline-block;"><gallery>
File:Map.png|Here
</gallery></li>
==Objectives==
* Talk to [[Ragman]]
* Survive and extract from [[Interchange]]
* Tell [[Ragman]] what you found
* Ensure access to [[Woods]]
** Hand over the cash to [[Skier]]
** (''Optional'') Collect the cash
** [[Toolset|Repair]] the radio on [[Customs]]
* [[Old letter|Search]] [[Room key|the room]]
'''If you kept the case'''
* Hand over 3 found [[Found in raid|<font color="red">in raid</font>]] [[Toolset]]s to [[Skier]]
<hr/>
* Board the [[icebreaker]]
===If you accept [[File:Savior icon.png|Savior ending|74x74px|link=]][[File:Debtor icon.png|Debtor ending]]===
* Talk to [[Skier]]
===Identical for all [[File:Savior icon.png|x]][[File:Debtor icon.png|x]][[File:Survivor icon.png|x]][[File:Fallen icon.png|x]]===
* Escape
==Guide==
* Not a step
`
const tracked = {
  objectives: [
    { id: 'a1', description: 'Talk to Ragman', sourceQuestId: 'one' },
    { id: 'a2', description: 'Survive and extract from Interchange', sourceQuestId: 'one' },
    { id: 'a3', description: 'Tell Ragman what you found', sourceQuestId: 'one', unlocks: [{ type: 'trader', id: 't-skier' }, { type: 'map', id: 'm-customs' }] },
    { id: 'a4', description: 'Hand over 250,000 RUB to Skier', sourceQuestId: 'two', unlocks: [{ type: 'map', id: 'm-woods' }] },
    { id: 'a5', description: 'Search the room', sourceQuestId: 'three', possibleLocations: [{ map: { id: 'm-customs' }, positions: [{ x: 1, y: 2, z: 3 }] }] },
  ],
}
const chapter = (before?: ReturnType<typeof chapterFrom>, page = PAGE) => chapterFrom({ title: 'Trip (story chapter)', page }, tracked, before, context)
const flat = (c = chapter()) => c.groups.flatMap((g) => g.steps)

describe('story pages', () => {
  it('splits a page into common steps, branches and endings', () => {
    expect(readSteps(PAGE).map((g) => [g.title, g.condition, g.branch, g.endings, g.lines.length])).toEqual([
      [undefined, undefined, undefined, undefined, 8],
      [undefined, 'If you kept the case', true, undefined, 1],
      [undefined, undefined, undefined, undefined, 1],
      ['If you accept', undefined, true, ['savior', 'debtor'], 1],
      ['Identical for all', undefined, undefined, undefined, 1],
    ])
  })
  it('takes ids, places and amounts from the game data', () => {
    const c = chapter()
    expect([c.slug, c.name, c.after, c.start]).toEqual(['trip', 'Trip', ['falling-skies'], ['Ask Mechanic about it.']])
    const steps = flat(c)
    expect(steps.slice(0, 3).map((s) => s.id)).toEqual(['a1', 'a2', 'a3'])
    const cash = steps.find((s) => s.id === 'a4')!
    expect(cash).toMatchObject({ text: 'Hand over 250,000 RUB to Skier', type: 'giveItem', count: 250000, items: ['rub'], opens: { maps: ['m-woods'] } })
    expect(steps.find((s) => s.optional)).toMatchObject({ text: 'Collect the cash', parent: cash.parent })
    expect(steps.find((s) => s.id === 'a5')).toMatchObject({ maps: ['m-customs'], requiredKeys: [['key']] })
    expect(steps.find((s) => /^Repair/.test(s.text))).toMatchObject({ type: 'plantItem', items: ['toolset'], maps: ['m-customs'] })
    expect(steps.find((s) => /^Hand over 3/.test(s.text))).toMatchObject({ count: 3, foundInRaid: true, items: ['toolset'] })
    expect(steps.find((s) => /^Board/.test(s.text))!.maps).toEqual(['m-ice'])
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length)
  })
  it('works out what comes before a step that unlocks something', () => {
    // Skier is needed to hand over the cash, and Ragman's stage unlocks Skier.
    expect(flat().find((s) => s.id === 'a4')!.before).toEqual(['a1', 'a2', 'a3'])
  })
  it('keeps the ids of reworded and known steps', () => {
    const first = chapter()
    const escape = flat(first).find((s) => s.text === 'Escape')!
    expect(escape.id).toBe('wiki:trip:escape')
    const reworded = chapter(first, PAGE.replace('* Escape', '* New step\n* Escape').replace('Board the [[icebreaker]]', 'Board the old [[icebreaker]]'))
    expect(flat(reworded).find((s) => s.text === 'Escape')!.id).toBe(escape.id)
    expect(flat(reworded).find((s) => /^Board/.test(s.text))!.id).toBe(flat(first).find((s) => /^Board/.test(s.text))!.id)
  })
  it('refuses to lose a step that unlocks something', () => {
    expect(() => chapter(undefined, PAGE.replace('* Tell [[Ragman]] what you found\n', ''))).toThrow(/déblocage/)
  })
  it('reads how a map is reached', () => {
    const notes = (text: string) => accessFrom(`==Notes==\n${text}\n==Features==\n`)
    expect(notes('This location can only be entered with a [[Card]] through [[Transits|transiting]] from [[Shoreline]].')).toEqual({ transitOnly: true })
    expect(notes('* This location can initially only be entered through [[Transits|transiting]] from [[Woods]] after unlocking it in the quest [[Skin]].\n'
      + '* Direct access from the location selection screen is unlocked upon completing the quest [[Invitation]].')).toEqual({ quest: 'Invitation', transitQuest: 'Skin' })
    expect(notes('* Direct access from the location selection screen is unlocked upon progressing through the story chapter [[Tour]].')).toBeUndefined()
  })
  it('links a trader quest to the step it waits for', () => {
    const page = (text: string) => `==Requirements==\n* ${text} in the [[Trip (story chapter)|Trip]] story chapter.\n==Objectives==\n`
    expect(waitsFor(page('Tell [[Ragman]] what you found'), [chapter()], index)).toEqual({ chapter: 'trip', step: 'a3', text: 'Tell Ragman what you found' })
    expect(waitsFor(page('Do something unheard of'), [chapter()], index)).toEqual({ chapter: 'trip', text: 'Do something unheard of' })
  })
})

const step = (id: string, s: Partial<StoryStep> = {}): StoryStep => ({ id, type: 'visit', text: id, maps: [], ...s })
const trip: Chapter = {
  slug: 'trip', name: 'Trip', altName: 'Trip', wiki: '', start: [], after: [],
  groups: [
    { steps: [
      step('zero', { auto: true, opens: { maps: ['interchange'], traders: ['ragman'] } }),
      step('one', { maps: ['interchange'] }),
      step('two', { opens: { maps: ['customs'], traders: ['skier'] } }),
      step('sum'), step('part-1', { parent: 'sum' }), step('hint', { parent: 'sum', optional: true }), step('part-2', { parent: 'sum' }),
    ] },
    { branch: true, condition: 'If', steps: [step('branch')] },
    { branch: true, title: 'Good', endings: ['savior'], steps: [step('good')] },
    { branch: true, title: 'Bad', endings: ['fallen'], steps: [step('bad')] },
    { steps: [step('last')] },
  ],
}
const on = (...ids: string[]): StoryMarks => Object.fromEntries(ids.map((id) => [id, true]))
const at = (...ids: string[]) => chapterState(trip, on(...ids))

describe('story progress', () => {
  it('counts required steps only, sums through their details', () => {
    expect(at()).toMatchObject({ followed: false, completed: 1, total: 6 })
    expect(at('one', 'hint')).toMatchObject({ followed: true, completed: 2, total: 6 })
    expect(at('part-1').done.has('sum')).toBe(false)
    expect(at('part-1', 'part-2').done.has('sum')).toBe(true)
    expect(at('one', 'two', 'part-1', 'part-2', 'last').finished).toBe(true)
  })
  it('counts a branch once entered, or when it leads to the ending aimed for', () => {
    expect(at('branch')).toMatchObject({ completed: 2, total: 7 })
    const aimed = at(endingMark('savior'))
    expect(aimed.total).toBe(7)
    expect([...aimed.discarded].map((g) => g.title)).toEqual(['Bad'])
    // What was already done there is never hidden.
    expect(at(endingMark('savior'), 'bad').discarded.size).toBe(0)
  })
  it('gives the next steps with their details', () => {
    expect(nextSteps(at('one')).map((s) => s.id)).toEqual(['two', 'part-1', 'hint', 'part-2', 'last'])
    expect(nextSteps(at('one', 'hint', 'part-1')).map((s) => s.id)).toEqual(['two', 'part-2', 'last'])
    expect(leftSteps(at('one', 'two', 'last', 'part-1')).map((s) => s.id)).toEqual(['hint', 'part-2'])
  })
  it('ticks everything up to a step, without optional steps or other branches', () => {
    const all = stepsOf(trip)
    expect(ticksUpTo(at(), all.find((s) => s.id === 'sum')!)).toEqual(['one', 'two', 'part-1', 'part-2'])
    expect(ticksUpTo(at('one'), all.find((s) => s.id === 'last')!)).toEqual(['two', 'part-1', 'part-2', 'last'])
    expect(ticksUpTo(at(), all.find((s) => s.id === 'good')!)).toEqual(['one', 'two', 'part-1', 'part-2', 'good'])
  })
  it('follows a chapter without any tick', () => {
    expect(at(followMark(trip)).followed).toBe(true)
    expect(asQuests([at('one')], 'next')).toMatchObject([{ slug: 'histoire-trip', chapter: 'trip' }])
  })
})

const quest = (slug: string, q: Partial<Quest> = {}): Quest => ({
  id: `id-${slug}`, slug, name: slug, altName: slug, trader: 'skier', level: 0, faction: 'Any',
  maps: [], requires: [], traderReqs: [], objectives: [], fails: [],
  rewards: { xp: 0, standing: [], items: [], offers: [], crafts: [], skills: [], traders: [] }, ...q,
})
const map = (access: GameMap['access']): GameMap =>
  ({ slug: 'customs', name: 'Customs', duration: 40, bosses: [], bossZones: [], accessKeys: [], exits: [], access })

describe('story locks', () => {
  const waiting = quest('waiting', { trader: 'ragman', story: { chapter: 'trip', step: 'last', text: '' } })
  const all = [quest('a'), waiting, quest('opens')]
  const now = (marks: StoryMarks, progress = {}, loyalty = {}) =>
    situation({ level: 1, loyalty, reputation: {} }, progress, 'all', buildGraph(all), locksOf([trip], marks))
  const customs = map({ step: { chapter: 'trip', id: 'two' }, from: [] })

  it('locks nothing while the story is not followed', () => {
    expect(isMapOpen(now({}), customs)).toBe(true)
    expect(hasMet(now({}), 'skier')).toBe(true)
    expect(hasStory(now({}), waiting)).toBe(true)
  })
  it('opens maps and traders as the story goes', () => {
    expect([isMapOpen(now(on('one')), customs), hasMet(now(on('one')), 'skier'), isAvailable(now(on('one')), all[0]!)]).toEqual([false, false, false])
    expect([isMapOpen(now(on('two')), customs), hasMet(now(on('two')), 'skier'), isAvailable(now(on('two')), all[0]!)]).toEqual([true, true, true])
    // The tutorial is behind everyone.
    expect(hasMet(now(on('one')), 'ragman')).toBe(true)
  })
  it('trusts a trader already met', () => {
    expect(hasMet(now(on('one'), { 'id-a': 'done' }), 'skier')).toBe(true)
    expect(hasMet(now(on('one'), {}, { skier: 2 }), 'skier')).toBe(true)
  })
  it('holds back a quest until its step', () => {
    expect(isAvailable(now(on('one')), waiting)).toBe(false)
    expect(isAvailable(now(on('last')), waiting)).toBe(true)
  })
  it('follows the quest that opens a map', () => {
    const ice = map({ quest: { name: 'Opens', slug: 'opens' }, from: [] })
    expect(isMapOpen(now({}), ice)).toBe(false)
    expect(isMapOpen(now({}, { 'id-opens': 'done' }), ice)).toBe(true)
    expect(isMapOpen(now({}), map({ quest: { name: 'Unknown here' }, from: [] }))).toBe(true)
  })
  it('counts only the quests the source lists', () => {
    const s = now({}, { 'id-a': 'done', 'id-waiting': 'done' })
    expect(hasCount(s, { trader: 'skier', level: 1, count: 1, among: ['opens'] })).toBe(false)
    expect(hasCount(s, { trader: 'skier', level: 1, count: 2, among: ['a', 'waiting'] })).toBe(true)
  })
})

describe.each(['fr', 'en'])('generated story (%s)', (lang) => {
  const data: Dataset = JSON.parse(readFileSync(`public/data/quests.${lang}.json`, 'utf8'))
  const steps = data.story.flatMap(stepsOf)

  it('has every chapter, with unique steps', () => {
    expect(data.story.length).toBeGreaterThanOrEqual(10)
    for (const c of data.story) expect(chapterState(c, {}).total, c.slug).toBeGreaterThan(5)
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length)
    const maps = new Set(data.maps.map((m) => m.slug))
    for (const s of steps) {
      for (const m of [...s.maps, ...s.opens?.maps ?? []]) expect(maps.has(m), m).toBe(true)
      for (const id of [...s.items ?? [], ...s.keys?.flat() ?? []]) expect(data.items[id]).toBeDefined()
      if (s.parent) expect(steps.some((p) => p.id === s.parent)).toBe(true)
    }
  })
  it('is in the right language', () => {
    expect(data.story[0]!.name).toBe(lang === 'fr' ? 'Excursion' : 'Tour')
    // A few new steps may wait for their French text.
    expect(steps.filter((s) => s.foreign).length).toBeLessThan(steps.length / 5)
  })
  it('opens every map and trader once Tour is done, in a possible order', () => {
    const tour = data.story.find((c) => c.slug === 'tour')!
    const held = data.maps.filter((m) => m.access?.step)
    expect(held.map((m) => m.slug)).toEqual(expect.arrayContaining(
      ['customs', 'factory', 'woods', 'shoreline', 'reserve', 'lighthouse', 'streets-of-tarkov', 'the-lab']))
    const s = (marks: StoryMarks) => situation({ level: 1, loyalty: {}, reputation: {} }, {}, 'all', buildGraph(data.quests), locksOf(data.story, marks))
    const byId = new Map(stepsOf(tour).map((x) => [x.id, x]))
    for (const m of held) {
      const opener = byId.get(m.access!.step!.id)!
      const now = s(on(opener.id, ...opener.before!))
      expect(isMapOpen(now, m), m.slug).toBe(true)
      for (const trader of opener.opens!.traders) expect(hasMet(now, trader)).toBe(true)
    }
    const reserve = held.find((m) => m.slug === 'reserve')!.access!.step!.id
    const opened = s(on(reserve, ...byId.get(reserve)!.before!))
    expect(held.filter((m) => isMapOpen(opened, m)).map((m) => m.slug).sort()).toEqual(['customs', 'factory', 'night-factory', 'reserve', 'shoreline', 'woods'])
    const finished = s(on(...stepsOf(tour).map((x) => x.id)))
    expect(held.every((m) => isMapOpen(finished, m))).toBe(true)
    expect([...finished.story.traders]).toEqual([])
  })
  it('puts its places on the maps', () => {
    const spots = steps.flatMap((s) => s.spots ?? [])
    expect(spots.length).toBeGreaterThan(80)
    const drawn = geometries as unknown as Record<string, unknown>
    for (const s of spots) expect(drawn[s.map], s.map).toBeDefined()
  })
  it('only holds quests back by steps that exist', () => {
    const waiting = data.quests.filter((q) => q.story)
    expect(waiting.length).toBeGreaterThan(0)
    for (const q of waiting) if (q.story!.step) expect(steps.some((s) => s.id === q.story!.step)).toBe(true)
  })
  it('joins the raid suggestions ahead of quests not started', () => {
    const tour = data.story.find((c) => c.slug === 'tour')!
    const [own] = asQuests([chapterState(tour, on(followMark(tour)))], 'next')
    const entry = (q: Quest) => ({ quest: q, objectives: q.objectives })
    const now = situation({ level: 10, loyalty: {}, reputation: {} }, {}, 'all', buildGraph(data.quests))
    const gear = JSON.parse(readFileSync(`public/data/gear.${lang}.json`, 'utf8'))
    const other = data.quests.find((q) => q.maps.includes('interchange'))!
    expect(suggestQuests([entry(other), entry(own!)], 'interchange', gear, now)[0]!.slug).toBe('histoire-tour')
  })
})
