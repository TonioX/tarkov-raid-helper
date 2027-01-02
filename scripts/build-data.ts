import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { findCycle } from '../src/domain/graph.ts'
import { API, ARSENAL_OUTPUT, arsenalNamesFor, CORRECTIONS_FILE, EXITS_FILE, GAME_MODE, GEOMETRY_FILE, gearOutputFor, LANGS, LAYOUTS_FILE, LOYALTY_FILE, MIN_GEAR, MIN_QUESTS, MIN_STATIONS, MIN_WEAPONS, outputFor, PLACES_FILE, STORY_FILE, STORY_FR_FILE } from './config.ts'
import { arsenalData } from './arsenal.ts'
import { withCorrections } from './corrections.ts'
import { gearData } from './gear.ts'
import { countPlaces, rememberPlaces, withPlaces } from './places.ts'
import { withoutRetired } from './retired.ts'
import { transform } from './transform.ts'

let sourceUpdatedAt: string | null = null

async function get(path: string): Promise<any> {
  const url = `${API}/${GAME_MODE}/${path}`
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`)
  if (path === 'tasks') {
    const modified = res.headers.get('last-modified')
    if (modified) sourceUpdatedAt = new Date(modified).toISOString()
  }
  const { data } = await res.json()
  if (!data) throw new Error(`${url} : réponse sans données`)
  return data
}

const codes = LANGS.map((l) => l.lang)
console.log(`Téléchargement des données ${GAME_MODE} (${codes.join(', ')})…`)

const FILES = ['tasks', 'traders', 'maps', 'items', 'hideout'] as const
const [raw, strings] = await Promise.all([
  Promise.all(FILES.map(get)),
  Promise.all(codes.map(async (lang) =>
    [lang, await Promise.all(FILES.map((file) => get(`${file}_${lang}`)))] as const)),
])
const [allTasks, traders, maps, allItems, hideout] = raw
const byLang = new Map(strings)
const loyalty = JSON.parse(await readFile(LOYALTY_FILE, 'utf8'))
const corrections = JSON.parse(await readFile(CORRECTIONS_FILE, 'utf8'))
const knownPlaces = await readFile(PLACES_FILE, 'utf8')
const places = rememberPlaces(JSON.parse(knownPlaces), allTasks.tasks)
const { tasks, items } = withoutRetired(
  withCorrections({ ...allTasks, tasks: withPlaces(allTasks.tasks, places) }, allItems, corrections), allItems, [...loyalty.retired, ...corrections.retired])
const layouts = JSON.parse(await readFile(LAYOUTS_FILE, 'utf8'))
const geometry = JSON.parse(await readFile(GEOMETRY_FILE, 'utf8'))
const exits = JSON.parse(await readFile(EXITS_FILE, 'utf8'))
const story = JSON.parse(await readFile(STORY_FILE, 'utf8'))
const french = JSON.parse(await readFile(STORY_FR_FILE, 'utf8'))
const [, , mapsEn, itemsEn] = byLang.get('en')!
const generatedAt = new Date().toISOString()

const datasets = LANGS.map(({ lang, alt }) => {
  const [trTasks, trTraders, trMaps, trItems, trHideout] = byLang.get(lang)!
  return transform(
    {
      tasks, traders, maps, items, hideout, loyalty, geometry, exits, story,
      ...(lang === 'fr' ? { storyTexts: french } : { storyAlt: french }),
      tr: { tasks: trTasks, tasksAlt: byLang.get(alt)![0], traders: trTraders, maps: trMaps, items: trItems, hideout: trHideout, mapsEn, itemsEn },
    },
    { gameMode: GAME_MODE, lang, sourceUpdatedAt, generatedAt },
  )
})

// Every language is checked before any file is written.
for (const { quests, hideout: stations } of datasets) {
  if (stations.length < MIN_STATIONS) {
    throw new Error(`Seulement ${stations.length} installations de planque reçues, fichiers non modifiés.`)
  }
  if (quests.length < MIN_QUESTS) {
    throw new Error(`Seulement ${quests.length} quêtes reçues, fichiers non modifiés.`)
  }
  if (new Set(quests.map((q) => q.slug)).size !== quests.length) {
    throw new Error('Deux quêtes partagent le même identifiant d’URL, fichiers non modifiés.')
  }
  const cycle = findCycle(quests)
  if (cycle) throw new Error(`Cycle de prérequis : ${cycle.join(' > ')}`)
}

/** The dates change on every run: only the rest tells whether the game did. */
const contentOf = ({ meta: _, ...content }: any) => JSON.stringify(content)

async function save(output: string, content: object, summary: string) {
  const before = await readFile(output, 'utf8').then(JSON.parse, () => null) // Missing or damaged: write it.
  if (before && contentOf(before) === contentOf(content)) {
    console.log(`${output} : aucun changement`)
    return
  }
  const json = JSON.stringify(content)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, json)
  console.log(`${output} : ${summary}, ${Math.round(json.length / 1024)} Ko`)
}

const stocks = LANGS.map(({ lang }) => ({ lang, gear: gearData(items, tasks, traders, byLang.get(lang)![3], layouts) }))
if (stocks[0]!.gear.items.length < MIN_GEAR) {
  throw new Error(`Seulement ${stocks[0]!.gear.items.length} équipements en vente, fichiers non modifiés.`)
}

const { arsenal, names } = arsenalData(items, tasks, traders)
if (arsenal.weapons.length < MIN_WEAPONS) {
  throw new Error(`Seulement ${arsenal.weapons.length} armes reçues, fichiers non modifiés.`)
}

for (const dataset of datasets) {
  await save(outputFor(dataset.meta.lang), dataset,
    `${dataset.quests.length} quêtes, ${dataset.maps.length} cartes, ${dataset.hideout.length} installations, ${Object.keys(dataset.items).length} objets, ${dataset.story.length} chapitres`)
}
for (const { lang, gear } of stocks) {
  await save(gearOutputFor(lang), gear, `${gear.items.length} équipements en vente`)
}

await save(ARSENAL_OUTPUT, arsenal, `${arsenal.weapons.length} armes, ${arsenal.parts.length} pièces, ${arsenal.ammo.length} munitions`)
for (const lang of codes) await save(arsenalNamesFor(lang), names(byLang.get(lang)![3]), 'noms des armes et pièces')

const undrawn = datasets[0]!.maps.filter((m) => m.undrawn).map((m) => m.name)
if (undrawn.length) console.warn(`Pas encore de fond de carte : ${undrawn.join(', ')}.`)

const allPlaces = `${JSON.stringify(places)}\n`
if (knownPlaces.trim() !== allPlaces.trim()) await writeFile(PLACES_FILE, allPlaces)
const given = countPlaces(rememberPlaces({}, allTasks.tasks))
console.log(`Emplacements d’objets de quête : ${countPlaces(places)} connus, ${given} donnés par la source aujourd’hui`)

const foreign = new Set(datasets[0]!.story.flatMap((c) => c.groups.flatMap((g) => g.steps.filter((s) => s.foreign).map((s) => s.text))))
if (foreign.size) console.warn(`${foreign.size} étapes de l’histoire sans texte français, à ajouter dans ${STORY_FR_FILE} :\n  ${[...foreign].join('\n  ')}`)

const unexplained = datasets[0]!.quests.filter((q) => q.hiddenCondition).length
if (unexplained) console.warn(`${unexplained} quêtes ont une condition inexpliquée : lance "npm run loyalty", puis "npm run data".`)
