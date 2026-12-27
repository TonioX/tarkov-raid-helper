/* Map backgrounds: geometry from tarkov.dev, SVG files from tarkov-dev-svg-maps
   (CC BY-NC-SA 4.0, credited on the map and in public/maps/LICENSE.txt). */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { MapGeometry } from '../src/domain/geometry.ts'
import { GEOMETRY_FILE, MAP_VARIANTS } from './config.ts'

const SOURCE = 'https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json'

/** French names. The source uses American numbering, where the 2nd floor is the "1er étage". */
const FLOOR_NAMES_FR: Record<string, string> = {
  '2nd Floor': '1er étage',
  '3rd Floor': '2e étage',
  '4th Floor': '3e étage',
  '5th Floor': '4e étage',
  'Second Level': '1er étage',
  Underground: 'Sous-sol',
  Technical: 'Niveau technique',
}
const floorName = (en: string) => ({ fr: FLOOR_NAMES_FR[en] ?? en, en })

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`)
  return res
}

const groups: any[] = await (await get(SOURCE)).json()
const geometry: Record<string, MapGeometry> = {}
const svgs = new Map<string, string>()

for (const group of groups) {
  const m = group.maps.find((x: any) => x.projection === 'interactive')
  if (!m) continue
  const svg = m.svgPath ? String(m.svgPath).split('/').pop()! : undefined
  if (svg) svgs.set(svg, m.svgPath)
  geometry[m.key] = {
    svg: svg && `maps/${svg}`,
    transform: m.transform,
    rotation: m.coordinateRotation ?? 0,
    bounds: (svg && m.svgBounds) || m.bounds,
    maxZoom: m.maxZoom,
    tileSize: m.tileSize ?? 256,
    author: m.author,
    authorLink: m.authorLink,
    base: { name: m.layerLabel ? floorName(m.layerLabel) : { fr: 'Niveau du sol', en: 'Ground level' }, source: svg ? m.svgLayer : m.tilePath },
    floors: (m.layers ?? [])
      .map((l: any) => ({
        name: floorName(l.name),
        source: svg ? l.svgLayer : l.tilePath,
        ...(/^(Underground|Garage|Tunnels|Bunkers|Technical)$|\(-\d+\)$/.test(l.name) && { below: true }),
        extents: (l.extents ?? []).map((e: any) => ({
          height: e.height,
          ...(e.bounds && { bounds: e.bounds.map((b: any) => [b[0], b[1]]) }),
        })),
      }))
      .filter((l: any) => l.source),
  }
}
for (const [variant, base] of Object.entries(MAP_VARIANTS)) {
  if (geometry[base]) geometry[variant] ??= geometry[base]
}
const known = Object.keys(await readFile(GEOMETRY_FILE, 'utf8').then(JSON.parse, () => ({})))
const lost = known.filter((slug) => !geometry[slug])
if (lost.length) throw new Error(`Cartes disparues de la source : ${lost.join(', ')}, rien n’a été écrit.`)

const files = await Promise.all([...svgs].map(async ([name, url]) => {
  const text = await (await get(url)).text()
  // These files are inserted in the page: refuse anything but drawing.
  if (/<script|<foreignObject|<image|\son\w+\s*=|javascript:|@import|url\(\s*['"]?https?:/i.test(text)) {
    throw new Error(`${name} contient autre chose que du dessin, rien n’a été écrit.`)
  }
  return [name, text] as const
}))

await mkdir('public/maps', { recursive: true })
await mkdir('src/data', { recursive: true })
await Promise.all(files.map(([name, text]) => writeFile(`public/maps/${name}`, text)))
await writeFile('public/maps/LICENSE.txt',
  `Cartes SVG : The Hideout, https://github.com/the-hideout/tarkov-dev-svg-maps
Licence : CC BY-NC-SA 4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/
Fichiers non modifiés. Usage commercial interdit.
`)
await writeFile(GEOMETRY_FILE, `${JSON.stringify(geometry)}\n`)
console.log(`${Object.keys(geometry).length} cartes, ${files.length} fonds SVG`)
