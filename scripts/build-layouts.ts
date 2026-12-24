/* The game draws each rig and backpack by hand; the source only gives the size
   of their compartments. The positions were surveyed by tarkov.dev (MIT). */
import { writeFile } from 'node:fs/promises'
import { LAYOUTS_FILE } from './config.ts'
import type { Layouts } from './gear.ts'

const SOURCE = 'https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/item-grids.json'

const res = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) })
if (!res.ok) throw new Error(`${SOURCE} : HTTP ${res.status}`)
const raw: Record<string, Array<Record<'row' | 'col' | 'width' | 'height', number>>> = await res.json()

const layouts: Layouts = {}
for (const id of Object.keys(raw).sort()) {
  const cells = raw[id]!.map((g): Layouts[string][number] => [g.width, g.height, g.col, g.row])
  if (cells.flat().every(Number.isFinite)) layouts[id] = cells
}
// 6B45 armored rig (Assault, EMR): column 2 is entered twice in a row of four.
const rig = layouts['68948b118c57a8a52301d7ae']
const [first, twin] = rig?.filter(([, , col, row]) => col === 2 && row === 1) ?? []
if (first && twin) twin[2] = 3

if (Object.keys(layouts).length < 50) throw new Error('Trop peu de dispositions reçues, fichier non modifié.')
await writeFile(LAYOUTS_FILE, `{\n${Object.entries(layouts).map(([id, l]) => `"${id}": ${JSON.stringify(l)}`).join(',\n')}\n}\n`)
console.log(`${LAYOUTS_FILE} : ${Object.keys(layouts).length} dispositions`)
