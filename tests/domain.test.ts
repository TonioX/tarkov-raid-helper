import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hideVariants } from '../scripts/transform.ts'
import { hasQuest, isAvailable, isLocked, situation, type Profile } from '../src/domain/availability.ts'
import { filterQuests, forFaction, type Progress } from '../src/domain/filter.ts'
import { ancestors, buildGraph, descendants, findCycle, requiredCompletions } from '../src/domain/graph.ts'
import { keyNeeds, questNeeds, sumNeeds } from '../src/domain/needs.ts'
import geometries from '../src/data/map-geometry.json'
import { contains, floorOf, rotate, type MapGeometry } from '../src/domain/geometry.ts'
import { fromFile, sanitize, toFile, type Saved } from '../src/domain/save.ts'
import type { GearData, GearItem, Slot } from '../src/domain/gear.ts'
import { planRaid, suggestQuests, wearOptions } from '../src/domain/raid.ts'
import { objectivesOn } from '../src/domain/spots.ts'
import type { Dataset, Objective, PrereqStatus, Quest } from '../src/domain/types.ts'

const objective = (o: Partial<Objective>): Objective =>
  ({ id: Math.random().toString(36), type: 'giveItem', text: '', maps: [], ...o })

const quest = (slug: string, q: Partial<Quest> = {}): Quest => ({
  id: `id-${slug}`, slug, name: slug, altName: slug, trader: 'prapor', level: 0, faction: 'Any',
  maps: [], requires: [], traderReqs: [], objectives: [], fails: [],
  rewards: { xp: 0, standing: [], items: [], offers: [], crafts: [], skills: [], traders: [] },
  ...q,
})
const after = (slug: string, status: PrereqStatus[] = ['complete']) => ({ quest: slug, status })

describe('needs', () => {
  it('counts find-then-hand-over once, and keeps the hand-over', () => {
    const uses = questNeeds(quest('a', { objectives: [
      objective({ type: 'findItem', items: ['x'], count: 3, foundInRaid: true }),
      objective({ type: 'giveItem', items: ['x'], count: 3, foundInRaid: true }),
    ] }))
    expect(uses.map((u) => [u.kind, u.count])).toEqual([['hand', 3]])
  })

  it('keeps a find objective that is never handed over', () => {
    const uses = questNeeds(quest('a', { objectives: [
      objective({ type: 'findItem', items: ['x'] }),
      objective({ type: 'giveItem', items: ['y'] }),
    ] }))
    expect(uses.map((u) => u.kind)).toEqual(['find', 'hand'])
  })

  it('ignores optional objectives', () => {
    expect(questNeeds(quest('a', { objectives: [objective({ items: ['x'], optional: true })] }))).toEqual([])
  })

  it('sums across quests and separates the found-in-raid share', () => {
    const uses = [
      quest('a', { objectives: [objective({ items: ['x'], count: 2, foundInRaid: true })] }),
      quest('b', { objectives: [objective({ items: ['x'], count: 5 })] }),
    ].flatMap(questNeeds)
    expect(sumNeeds(uses)).toMatchObject([{ total: 7, foundInRaid: 2 }])
  })

  it('merges repeated requests of one quest without touching the source', () => {
    const uses = questNeeds(quest('a', { objectives: [objective({ items: ['x'] }), objective({ items: ['x'], count: 2 })] }))
    expect(sumNeeds(uses)).toMatchObject([{ total: 3, uses: [{ count: 3 }] }])
    expect(uses.map((u) => u.count)).toEqual([1, 2])
  })

  it('never merges alternatives with a precise item', () => {
    const uses = questNeeds(quest('a', { objectives: [
      objective({ items: ['x', 'y'] }), objective({ items: ['y', 'x'] }), objective({ items: ['x'] }),
    ] }))
    expect(sumNeeds(uses).map((n) => [n.key, n.total])).toEqual([['x+y', 2], ['x', 1]])
  })

  it('lists a key once per quest', () => {
    const a = quest('a')
    const o = objective({ keys: [['k1'], ['k2', 'k3']] })
    expect(keyNeeds([{ quest: a, objectives: [o, o] }]).map((k) => [k.key, k.quests.length]))
      .toEqual([['k1', 1], ['k2+k3', 1]])
  })
})

describe('graph', () => {
  const quests = [
    quest('a'),
    quest('b', { requires: [after('a')] }),
    quest('c', { requires: [after('b')] }),
    quest('d', { requires: [after('c'), after('a')] }),
    quest('e', { requires: [after('b', ['failed'])] }),
  ]
  const graph = buildGraph(quests)

  it('walks both ways', () => {
    expect([...ancestors(graph, 'd')].sort()).toEqual(['a', 'b', 'c'])
    expect([...descendants(graph, 'b')].sort()).toEqual(['c', 'd', 'e'])
  })
  it('does not complete a quest that must be failed', () => {
    expect([...requiredCompletions(graph, 'e')]).toEqual([])
  })
  it('detects cycles', () => {
    expect(findCycle(quests)).toBeNull()
    expect(findCycle([quest('x', { requires: [after('y')] }), quest('y', { requires: [after('x')] })])).toEqual(['x', 'y'])
  })
})

describe('filter', () => {
  const quests = [
    quest('a', { name: 'Épicerie du Coin', altName: 'Corner Shop', maps: ['customs'] }),
    quest('b', { faction: 'BEAR' }),
  ]
  it('searches both languages without accents', () => {
    expect(filterQuests(quests, { search: 'coin epicerie' }, {})).toHaveLength(1)
    expect(filterQuests(quests, { search: 'SHOP' }, {})).toHaveLength(1)
  })
  it('filters by progress, map and faction', () => {
    expect(filterQuests(quests, { status: 'open' }, { 'id-a': 'done' }).map((q) => q.slug)).toEqual(['b'])
    expect(filterQuests(quests, { map: 'toutes' }, {}).map((q) => q.slug)).toEqual(['b'])
    expect(forFaction(quests, 'USEC').map((q) => q.slug)).toEqual(['a'])
  })
})

describe('geometry', () => {
  const map = {
    floors: [
      { name: { fr: 'étage', en: 'floor' }, source: 'a', extents: [{ height: [3, 6], bounds: [[[10, 10], [0, 0]]] }] },
      { name: { fr: 'cave', en: 'cellar' }, source: 'b', extents: [{ height: [-100, -1] }] },
    ],
  } as unknown as MapGeometry
  const spot = (x: number, y: number, z: number) => ({ map: 'm', x, y, z })
  it('finds the floor from height and building', () => {
    expect(floorOf(map, spot(5, 4, 5))).toBe(0)
    expect(floorOf(map, spot(50, 4, 5))).toBe(-1)
    expect(floorOf(map, spot(50, -4, 5))).toBe(1)
  })
  it('rotates like the source maps', () => {
    const [x, y] = rotate(2, 3, 90)
    expect([Math.round(x), Math.round(y)]).toEqual([-3, 2])
  })
})

it('hides a map variant only when its base is present', () => {
  expect(hideVariants(['ground-zero', 'ground-zero-21'])).toEqual(['ground-zero'])
  expect(hideVariants(['night-factory'])).toEqual(['night-factory'])
})

const load = (lang: string): Dataset => JSON.parse(readFileSync(`public/data/quests.${lang}.json`, 'utf8'))

describe.each(['fr', 'en'])('generated dataset (%s)', (lang) => {
  const data = load(lang)
  it('explains nearly every internal condition with a trader loyalty level', () => {
    // New quests may take a few days to reach the wiki: the site flags those.
    expect(data.quests.filter((q) => q.hiddenCondition).length).toBeLessThan(25)
    const counted = data.quests.filter((q) => q.questCounts)
    expect(counted.length).toBeGreaterThan(100)
    for (const q of counted) {
      for (const c of q.questCounts!) {
        expect(c.trader).toBe(q.trader)
        expect(q.traderReqs).toContainEqual({ trader: c.trader, kind: 'level', op: '>=', value: c.level })
      }
    }
  })
  it('is in the right language', () => expect(data.meta.lang).toBe(lang))
  it('is PvE', () => expect(data.meta.gameMode).toBe('pve'))
  it('places every spot on its map, exits being allowed just past the edge', () => {
    const MARGIN = 20
    const near = ([a, b]: MapGeometry['bounds'], s: { x: number; z: number }) =>
      [-MARGIN, MARGIN].some((dx) => [-MARGIN, MARGIN].some((dz) => contains([a, b], s.x + dx, s.z + dz)))
    const maps = geometries as unknown as Record<string, MapGeometry>
    const outside = data.quests.flatMap((q) => q.objectives.flatMap((o) => (o.spots ?? [])
      .filter((s) => !maps[s.map] || !near(maps[s.map]!.bounds, s))
      .map((s) => `${q.slug} ${s.map} ${s.x},${s.z}`)))
    expect(outside).toEqual([])
  })
  it('has no dangling reference', () => {
    const slugs = new Set(data.quests.map((q) => q.slug))
    const maps = new Set(data.maps.map((m) => m.slug))
    const traders = new Set(data.traders.map((t) => t.slug))
    for (const q of data.quests) {
      expect(traders.has(q.trader)).toBe(true)
      for (const r of q.requires) expect(slugs.has(r.quest)).toBe(true)
      for (const o of q.objectives) {
        for (const m of o.maps) expect(maps.has(m)).toBe(true)
        for (const i of [...(o.items ?? []), ...(o.keys ?? []).flat(), ...(o.weapons ?? [])]) expect(data.items[i]).toBeDefined()
      }
    }
  })
})

it('offers the same quests in both languages, only the words differ', () => {
  const [fr, en] = [load('fr'), load('en')]
  const facts = (d: Dataset) => new Map(d.quests.map((q) =>
    [q.id, [q.slug, q.level, q.maps, q.requires, q.objectives.map((o) => [o.id, o.count, o.items, o.spots])]]))
  expect(facts(en)).toEqual(facts(fr))
  const enNames = new Map(en.quests.map((q) => [q.id, q.name]))
  expect(fr.quests.every((q) => q.altName === enNames.get(q.id))).toBe(true)
})

describe('availability', () => {
  const none: Profile = { level: 1, loyalty: {}, reputation: {} }
  const level = (value: number) => ({ trader: 'prapor', kind: 'level', op: '>=', value })
  const at = (quests: Quest[], profile: Partial<Profile>, progress: Progress = {}, faction: 'all' | 'BEAR' | 'USEC' = 'all') =>
    situation({ ...none, ...profile }, progress, faction, buildGraph(quests))

  it('checks player and trader levels', () => {
    const q = quest('a', { level: 10, traderReqs: [level(2)] })
    expect(isAvailable(at([q], { level: 10 }), q)).toBe(false)
    expect(isAvailable(at([q], { level: 9, loyalty: { prapor: 2 } }), q)).toBe(false)
    expect(isAvailable(at([q], { level: 10, loyalty: { prapor: 2 } }), q)).toBe(true)
  })
  it('checks reputation both ways', () => {
    const q = quest('a', { traderReqs: [{ trader: 'fence', kind: 'reputation', op: '<=', value: -1 }] })
    expect(isAvailable(at([q], {}), q)).toBe(false)
    expect(isAvailable(at([q], { reputation: { fence: -1.5 } }), q)).toBe(true)
  })
  it('counts completed quests of the right level only', () => {
    const q = quest('q', { traderReqs: [level(1)], questCounts: [{ trader: 'prapor', level: 1, count: 1 }] })
    const all = [q, quest('one', { traderReqs: [level(1)] }), quest('two', { traderReqs: [level(2)] })]
    expect(isAvailable(at(all, {}, { 'id-two': 'done' }), q)).toBe(false)
    expect(isAvailable(at(all, {}, { 'id-one': 'active' }), q)).toBe(false)
    expect(isAvailable(at(all, {}, { 'id-one': 'done' }), q)).toBe(true)
  })
  it('follows prerequisite status, faction and incompatible quests', () => {
    const bear = quest('bear', { faction: 'BEAR' })
    const q = quest('q', { requires: [after('bear')], failedBy: ['rival'] })
    const all = [bear, q, quest('rival')]
    expect(hasQuest(at(all, {}, {}, 'BEAR'), after('bear'))).toBe(false)
    expect(hasQuest(at(all, {}, {}, 'USEC'), after('bear'))).toBe(true)
    expect(hasQuest(at(all, {}, { 'id-bear': 'active' }), after('bear', ['active']))).toBe(true)
    expect(isAvailable(at(all, {}, { 'id-bear': 'done' }), q)).toBe(true)
    expect(isAvailable(at(all, {}, { 'id-bear': 'done', 'id-rival': 'done' }), q)).toBe(false)
  })
  it('waits for the trader to be unlocked', () => {
    const intro = quest('intro')
    intro.rewards.traders = ['jaeger']
    const q = quest('q', { trader: 'jaeger' })
    const all = [intro, q, quest('other', { trader: 'jaeger' })]
    expect(isAvailable(at(all, {}), q)).toBe(false)
    expect(isAvailable(at(all, {}, { 'id-intro': 'done' }), q)).toBe(true)
    expect(isAvailable(at(all, {}, { 'id-other': 'active' }), q)).toBe(true)
    expect(isAvailable(at(all, { loyalty: { jaeger: 2 } }), q)).toBe(true)
  })
  it('never locks a started quest', () => {
    const q = quest('a', { level: 50 })
    expect(isLocked(at([q], {}), q)).toBe(true)
    expect(isLocked(at([q], {}, { 'id-a': 'active' }), q)).toBe(false)
  })

  it.each(['BEAR', 'USEC'] as const)('lets a maxed %s player reach every quest', (faction) => {
    const data = load('fr')
    const mine = forFaction(data.quests, faction)
    // Incompatible quests cannot all be done, so exclusions are left out here.
    const graph = buildGraph(data.quests.map((q) => ({ ...q, failedBy: undefined })))
    // Traders to unlock start at level 1, or their level would prove them unlocked.
    const loyalty = Object.fromEntries(data.traders.filter((t) => !graph.traderUnlocks.has(t.slug)).map((t) => [t.slug, 4]))
    const progress: Progress = {}
    for (let before = -1; before !== Object.keys(progress).length;) {
      before = Object.keys(progress).length
      for (const [trader, by] of graph.traderUnlocks) if (by.some((q) => progress[q.id])) loyalty[trader] = 4
      const reachable = [-10, 10].map((fence) =>
        situation({ level: 79, loyalty, reputation: { fence } }, progress, faction, graph))
      for (const q of mine) {
        if (reachable.some((s) => isAvailable(s, graph.bySlug.get(q.slug)!))) progress[q.id] = 'done'
      }
    }
    expect(mine.filter((q) => !progress[q.id]).map((q) => q.slug)).toEqual([])
  })
})

describe('backup', () => {
  const saved: Saved = {
    progress: { a: 'done', b: 'active' },
    faction: 'USEC',
    profile: { level: 23, loyalty: { prapor: 3 }, reputation: { fence: -1.5 } },
    availableOnly: true,
  }
  const now = new Date('2026-12-24T12:00:00Z')

  it('restores what was exported', () => {
    expect(fromFile(toFile(saved, now), new Set(['a', 'b']))).toEqual({
      saved: { progress: saved.progress, faction: 'USEC', profile: saved.profile }, exportedAt: now, unknown: 0,
    })
  })
  it('skips and counts quests that no longer exist', () => {
    expect(fromFile(toFile(saved, now), new Set(['a']))).toMatchObject({ saved: { progress: { a: 'done' } }, unknown: 1 })
  })
  it('refuses anything else', () => {
    const none = new Set<string>()
    for (const text of ['', '{oops']) expect(fromFile(text, none)).toBe('unreadable')
    for (const text of ['null', '[]', '42', '{"progress":{}}']) expect(fromFile(text, none)).toBe('foreign')
    expect(fromFile(toFile(saved, now).replace('"version": 1', '"version": 2'), none)).toBe('newer')
  })
  it('cleans damaged values', () => {
    expect(sanitize({ progress: { a: 'done', b: 'hacked', c: 1 }, faction: 'X', profile: { level: 999, loyalty: { p: '4', q: 2 } } }))
      .toEqual({
        progress: { a: 'done' }, faction: 'all', profile: { level: 1, loyalty: { q: 2 }, reputation: {} }, availableOnly: false,
      })
  })
})

describe('raid plan', () => {
  const item = (id: string, slot: Slot, power: number, price: number, more: Partial<GearItem> = {}): GearItem =>
    ({ id, base: id, name: id, short: id, icon: '', slot, power, offers: [{ trader: 'prapor', level: 1, price }], ...more })
  const gear: GearData = {
    items: [
      item('ak', 'primary', 0, 500, { caliber: 'c1', allround: true }),
      item('elite', 'primary', 0, 900, { caliber: 'c2', allround: true, offers: [{ trader: 'prapor', level: 4, price: 900 }] }),
      item('c1-good', 'ammo', 40, 10, { caliber: 'c1' }), item('c1-cheap', 'ammo', 22, 1, { caliber: 'c1' }),
      item('c2-ammo', 'ammo', 60, 10, { caliber: 'c2' }),
      item('vest3', 'body', 3, 100), item('vest5', 'body', 5, 900), item('helmet', 'head', 3, 50),
    ],
    slots: { ak: 'primary', bolt: 'primary', shotgun: 'primary', lmg: 'primary', vest3: 'body', vest5: 'body', helmet: 'head', mask: 'face' },
    calibers: { ak: 'c1' },
    fits: { ak: ['silencer'] },
  }
  const shoot = (slug: string, o: Partial<Objective>) => quest(slug, { objectives: [objective({ type: 'shoot', ...o })] })
  const plan = (quests: Quest[], loyalty = {}, budget: 'best' | 'cheap' = 'best') => planRaid(
    quests.map((q) => ({ quest: q, objectives: q.objectives })), gear,
    situation({ level: 1, loyalty, reputation: {} }, {}, 'all', buildGraph(quests)), budget)
  const ids = (p: { gear: Array<{ id: string }> }) => p.gear.map((g) => g.id)

  it('proposes the best kit sold at the trader level, or a cheap one', () => {
    expect(plan([]).weapons.map((w) => [w.id, w.ammo?.item.id])).toEqual([['ak', 'c1-good']])
    expect(plan([], { prapor: 4 }).weapons[0]!.id).toBe('elite')
    expect(ids(plan([]))).toEqual(['vest5', 'helmet'])
    const cheap = plan([], {}, 'cheap')
    expect([cheap.weapons[0]!.ammo!.item.id, ...ids(cheap)]).toEqual(['c1-cheap', 'vest3', 'helmet'])
    expect(cheap.total).toBe(500 + 120 + 100 + 50)
  })
  it('takes the weapon that serves the most quests', () => {
    const p = plan([shoot('a', { weapons: ['bolt', 'ak'] }), shoot('b', { weapons: ['ak'] })])
    expect(p.weapons.map((w) => [w.id, w.uses.length])).toEqual([['ak', 2]])
  })
  it('only takes a weapon that can carry the required parts', () => {
    const p = plan([shoot('a', { weapons: ['bolt', 'ak'], mods: [['silencer']] })])
    expect(p.weapons.map((w) => [w.id, w.mods, w.others])).toEqual([['ak', [['silencer']], []]])
    expect(plan([shoot('b', { weapons: ['bolt'], mods: [['silencer']] })]).conflicts).toHaveLength(1)
  })
  it('reports a third main weapon as a conflict', () => {
    const p = plan([shoot('a', { weapons: ['bolt'] }), shoot('b', { weapons: ['shotgun'] }), shoot('c', { weapons: ['lmg'] })])
    expect(p.weapons).toHaveLength(2)
    expect(p.conflicts.map((c) => [c.quest.slug, c.kind])).toEqual([['c', 'weapon']])
  })
  it('suggests no armor when a quest forbids it, and reports the clash', () => {
    const bare = shoot('bare', { notWearing: ['vest3', 'vest5'] })
    expect(ids(plan([bare]))).toEqual(['helmet'])
    expect(plan([bare]).barred).toEqual(['body'])
    expect(plan([bare, shoot('armored', { wearing: [['vest3']] })]).conflicts.map((c) => c.kind)).toEqual(['gear'])
  })
  it('reads clothing on different places as all required', () => {
    const slotOf = (id: string) => gear.slots[id]!
    expect(wearOptions([['vest3'], ['helmet']], slotOf)).toEqual([['vest3', 'helmet']])
    expect(wearOptions([['vest3'], ['vest5']], slotOf)).toEqual([['vest3'], ['vest5']])
  })
  it('intersects hours across midnight', () => {
    expect(plan([shoot('a', { hours: [21, 6] }), shoot('b', { hours: [22, 7] })]).hours).toEqual([22, 6])
    expect(plan([shoot('a', { hours: [21, 6] }), shoot('b', { hours: [10, 12] })]).conflicts.map((c) => c.kind)).toEqual(['hours'])
  })

  it.each([1, 2, 3, 4])('builds a complete kit and compatible quests on every real map (LL%i)', (level) => {
    const data = load('fr')
    const stock: GearData = JSON.parse(readFileSync('public/data/gear.fr.json', 'utf8'))
    const loyalty = Object.fromEntries(data.traders.map((t) => [t.slug, level]))
    const s = situation({ level: level * 15, loyalty, reputation: {} }, {}, 'USEC', buildGraph(data.quests))
    for (const map of data.maps) {
      const entries = forFaction(data.quests, 'USEC').filter((q) => isAvailable(s, q))
        .map((q) => ({ quest: q, objectives: objectivesOn(q, map.slug) })).filter((e) => e.objectives.length)
      const chosen = suggestQuests(entries, map.slug, stock, s)
      const p = planRaid(entries.filter((e) => chosen.includes(e.quest)), stock, s, 'best')
      expect(p.conflicts).toEqual([])
      expect(p.weapons.length).toBeGreaterThan(0)
      expect(p.total).toBeGreaterThan(0)
      for (const g of p.gear) expect(g.buy || data.items[g.id]).toBeTruthy()
    }
  })
})
