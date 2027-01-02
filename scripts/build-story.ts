/* Writes the story chapters: steps, branches, what they unlock, and the trader quests they hold back.
   Run it before build-data.ts, which applies the file. */
import { readFile, writeFile } from 'node:fs/promises'
import { API, GAME_MODE, STORY_FILE, TRACKER_URLS } from './config.ts'
import { itemIndex, type Index } from './corrections.ts'
import { accessFrom, chapterFrom, chapterSlug, waitsFor, type Story } from './story.ts'
import { getJson, linksOf, listedTitles, section, wikiPages } from './wiki.ts'

type Raw = any

const data = (file: string) => getJson(`${API}/${GAME_MODE}/${file}`).then((r) => r.data)
const tracker = async (): Promise<Raw | null> => {
  for (const url of TRACKER_URLS) {
    const found = await getJson(url).catch(() => null)
    if (found?.storyChapters) return found.storyChapters
  }
  return null
}

const [source, traders, maps, items, en, enTraders, enMaps, enItems, listed, tracked, before] = await Promise.all([
  data('tasks'), data('traders'), data('maps'), data('items'),
  data('tasks_en'), data('traders_en'), data('maps_en'), data('items_en'),
  listedTitles(), tracker(),
  readFile(STORY_FILE, 'utf8').then(JSON.parse, () => null) as Promise<Story | null>,
])
// Places and unlocks only come from there: without it, the last file is better than a poorer one.
if (!tracked) throw new Error('TarkovTracker indisponible : chapitres de la dernière fois gardés.')

const LIST = 'Story chapters'
const mapList = Object.values<Raw>(maps.maps).map((m) => ({ id: m.id as string, slug: m.normalizedName as string, name: enMaps[m.name] ?? m.name as string }))
const pages = await wikiPages([LIST, ...listed, ...mapList.map((m) => m.name)])
const titles = [...new Set(linksOf(pages.get(LIST)!.text))]
const chapterPages = await wikiPages(titles)
const wanted = titles.filter((t) => /\{\{\s*Infobox quest/i.test(chapterPages.get(t)!.text) && section(chapterPages.get(t)!.text, 'Objectives').length)

const itemOf = itemIndex(items.items, enItems, source.questItems, en)
const renamed = await wikiPages(wanted.flatMap((t) => section(chapterPages.get(t)!.text, 'Objectives').flatMap(linksOf)).filter((l) => !itemOf(l)))
const index: Index = {
  maps: new Map(mapList.map((m) => [m.name, m.id])),
  traders: new Map(Object.values<Raw>(traders).map((t) => [enTraders[t.name] ?? t.name, t.id])),
  item: (title) => itemOf(title) ?? itemOf(renamed.get(title)?.title ?? ''),
}
const isKey = (id: string) => Boolean(items.items[id]?.types?.includes('keys'))

const order = (slug: string) => (Object.values<Raw>(tracked).find((c) => c.id === slug)?.order as number | undefined) ?? 99
const chapters = wanted
  .map((title) => chapterFrom(
    { title, page: chapterPages.get(title)!.text },
    Object.values<Raw>(tracked).find((c) => c.id === chapterSlug(title)),
    before?.chapters.find((c) => c.slug === chapterSlug(title)),
    { index, isKey },
  ))
  .sort((a, b) => order(a.slug) - order(b.slug) || a.name.localeCompare(b.name))

const gone = (before?.chapters ?? []).filter((c) => !chapters.some((x) => x.slug === c.slug))
if (!chapters.length || gone.length) throw new Error(`Chapitres absents du wiki : ${gone.map((c) => c.name).join(', ') || 'tous'}. Fichier non modifié.`)

const access: Story['access'] = {}
for (const { slug, name } of mapList) {
  const how = accessFrom(pages.get(name)?.text ?? '')
  if (how) access[slug] = how
}
const quests: Story['quests'] = {}
for (const title of [...listed].sort()) {
  const waits = waitsFor(pages.get(title)!.text, chapters, index)
  if (waits) quests[pages.get(title)!.title] = waits
}

const result: Story = { chapters, access, quests }
await writeFile(STORY_FILE, `${JSON.stringify(result, null, 1)}\n`)
const steps = chapters.flatMap((c) => c.groups.flatMap((g) => g.steps))
console.log(`${STORY_FILE} : ${chapters.length} chapitres, ${steps.length} étapes, ${steps.filter((s) => s.possibleLocations).length} placées, `
  + `${steps.flatMap((s) => s.opens?.maps ?? []).length} cartes débloquées, ${Object.keys(quests).length} quêtes liées`)
