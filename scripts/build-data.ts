import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Dataset } from '../src/domain/types.ts'
import { findCycle } from '../src/domain/graph.ts'
import { API, GAME_MODE, LANGS, LOYALTY_FILE, MIN_QUESTS, outputFor } from './config.ts'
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

const FILES = ['tasks', 'traders', 'maps', 'items'] as const
const [raw, strings] = await Promise.all([
  Promise.all(FILES.map(get)),
  Promise.all(codes.map(async (lang) =>
    [lang, await Promise.all(FILES.map((file) => get(`${file}_${lang}`)))] as const)),
])
const [tasks, traders, maps, items] = raw
const byLang = new Map(strings)
const loyalty = JSON.parse(await readFile(LOYALTY_FILE, 'utf8'))
const generatedAt = new Date().toISOString()

const datasets = LANGS.map(({ lang, alt }) => {
  const [trTasks, trTraders, trMaps, trItems] = byLang.get(lang)!
  return transform(
    {
      tasks, traders, maps, items, loyalty,
      tr: { tasks: trTasks, tasksAlt: byLang.get(alt)![0], traders: trTraders, maps: trMaps, items: trItems },
    },
    { gameMode: GAME_MODE, lang, sourceUpdatedAt, generatedAt },
  )
})

// Every language is checked before any file is written.
for (const { quests } of datasets) {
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
const contentOf = ({ meta: _, ...content }: Dataset) => JSON.stringify(content)

async function isUnchanged(output: string, dataset: Dataset): Promise<boolean> {
  try {
    return contentOf(JSON.parse(await readFile(output, 'utf8'))) === contentOf(dataset)
  } catch {
    return false // Missing or damaged file: write it.
  }
}

for (const dataset of datasets) {
  const output = outputFor(dataset.meta.lang)
  if (await isUnchanged(output, dataset)) {
    console.log(`${output} : aucun changement`)
    continue
  }
  const json = JSON.stringify(dataset)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, json)
  console.log(
    `${output} : ${dataset.quests.length} quêtes, ${dataset.traders.length} marchands, `
    + `${dataset.maps.length} cartes, ${Object.keys(dataset.items).length} objets, `
    + `${Math.round(json.length / 1024)} Ko`,
  )
}

const unexplained = datasets[0]!.quests.filter((q) => q.hiddenCondition).length
if (unexplained) console.warn(`${unexplained} quêtes ont une condition inexpliquée : lance "npm run loyalty", puis "npm run data".`)
