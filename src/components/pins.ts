import L from 'leaflet'
import { floorOf, type MapGeometry } from '../domain/geometry.ts'
import type { BossZone, Exit, Item } from '../domain/types.ts'
import type { Messages } from '../i18n/index.tsx'
import { textBlock, type Pin } from './pin-layer.ts'

const SVG = 'http://www.w3.org/2000/svg'
const OUT = 'M2 2h6v2H4v8h4v2H2zM9 4l5 4-5 4V9H6V7h3z'
const ACROSS = 'M5 2 1 5.5 5 9V6.5h9v-2H5zM11 7l4 3.5-4 3.5v-2.5H2v-2h9z'

function icon(path: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('aria-hidden', 'true')
  const shape = document.createElementNS(SVG, 'path')
  shape.setAttribute('d', path)
  svg.append(shape)
  return svg
}

export function exitPin(e: Exit, geometry: MapGeometry, floor: number, t: Messages, items: Record<string, Item>): Pin {
  const name = e.side === 'transit' ? t.exits.to(e.name) : e.name
  return {
    at: L.latLng(e.spot.z, e.spot.x),
    here: floorOf(geometry, e.spot) === floor,
    className: `exit-${e.side}${e.unlisted ? ' is-unlisted' : ''}`,
    size: 20,
    icon: icon(e.side === 'transit' ? ACROSS : OUT),
    name,
    quiet: e.unlisted,
    outline: e.spot.outline?.map(([x, z]) => L.latLng(z, x)),
    details: () => textBlock(name, [
      t.exits.sides[e.side],
      e.cost && t.exits.cost(items[e.cost.item]!.name, e.cost.count, !!e.needs?.includes('vehicle')),
      e.keys && t.exits.key(e.keys.map((id) => items[id]!.name).join(', ')),
      ...(e.needs ?? []).map((need) => t.exits.needs[need]),
      e.uncertain && t.exits.uncertain,
      e.unlisted && t.exits.unlisted,
    ]),
  }
}

export function bossPin(zone: BossZone, map: string, geometry: MapGeometry, floor: number, t: Messages): Pin {
  const places = zone.places.map(([x, y, z]) => ({ x, z, here: floorOf(geometry, { map, x, y, z }) === floor }))
  // The marker goes on the most central place, on the floor shown if there is one.
  const choice = places.some((p) => p.here) ? places.filter((p) => p.here) : places
  const middle = { x: 0, z: 0 }
  for (const p of choice) { middle.x += p.x / choice.length; middle.z += p.z / choice.length }
  const away = (p: { x: number; z: number }) => Math.hypot(p.x - middle.x, p.z - middle.z)
  const center = choice.reduce((best, p) => (away(p) < away(best) ? p : best))
  const portrait = document.createElement('img')
  portrait.src = zone.bosses[0]!.image
  portrait.alt = ''
  return {
    at: L.latLng(center.z, center.x),
    here: center.here,
    className: 'pin-boss',
    size: 28,
    icon: portrait,
    name: zone.bosses.map((b) => b.name).join(', '),
    dots: places.length > 1 ? places.map((p) => ({ at: L.latLng(p.z, p.x), here: p.here })) : undefined,
    details: () => {
      const box = document.createElement('div')
      box.className = 'pin-details'
      if (zone.name) box.append(textBlock(zone.name, []))
      box.append(...zone.bosses.map((b) => textBlock(b.name, [
        t.bosses.chance(b.chance, b.total),
        !!b.groups && t.bosses.groups(b.groups),
        b.guards && t.bosses.guards(b.guards),
        b.delay ? t.bosses.delay(b.delay, !!b.triggered) : b.triggered && t.bosses.triggered,
        b.night && t.bosses.night,
        b.wanders && t.bosses.wanders,
      ])))
      return box
    },
  }
}
