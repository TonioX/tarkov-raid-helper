import L from 'leaflet'
import type { Exit, Item } from '../domain/types.ts'
import type { Messages } from '../i18n/index.tsx'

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

const titleOf = (t: Messages, e: Exit) => (e.side === 'transit' ? t.exits.to(e.name) : e.name)

function details(t: Messages, items: Record<string, Item>, e: Exit): HTMLElement {
  const box = document.createElement('div')
  const title = document.createElement('b')
  title.textContent = titleOf(t, e)
  box.append(title)
  const lines = [
    t.exits.sides[e.side],
    e.cost && t.exits.cost(items[e.cost.item]!.name, e.cost.count, !!e.needs?.includes('vehicle')),
    e.keys && t.exits.key(e.keys.map((id) => items[id]!.name).join(', ')),
    ...(e.needs ?? []).map((need) => t.exits.needs[need]),
    e.uncertain && t.exits.uncertain,
    e.unlisted && t.exits.unlisted,
  ]
  for (const line of lines) {
    if (!line) continue
    const row = document.createElement('div')
    row.textContent = line
    box.append(row)
  }
  return box
}

/** Where a name may be written around its marker, best first. */
const SIDES = ['right', 'left', 'top', 'bottom']
/** Exits closer than this on screen share their tooltip. */
const NEAR = 12

export type PlacedExit = Exit & { floor: number }

/** Exits sit under the quest markers, which stay the subject of the map. */
export function drawExits(map: L.Map, exits: PlacedExit[], floor: number, t: Messages, items: Record<string, Item>): () => void {
  const layer = L.layerGroup().addTo(map)
  const at = (e: Exit) => L.latLng(e.spot.z, e.spot.x)
  const describe = (e: Exit) => {
    const here = map.latLngToContainerPoint(at(e))
    const box = document.createElement('div')
    box.className = 'exit-details'
    const others = exits.filter((o) => o !== e && map.latLngToContainerPoint(at(o)).distanceTo(here) <= NEAR)
    box.append(...[e, ...others].map((x) => details(t, items, x)))
    return box
  }
  /** Near the top or bottom edge, slides the tooltip back inside the frame. */
  const keepInside = ({ tooltip }: L.TooltipEvent) => {
    tooltip.options.offset = [0, 0]
    tooltip.update()
    const frame = map.getContainer().getBoundingClientRect()
    const box = tooltip.getElement()!.getBoundingClientRect()
    const shift = Math.max(frame.top + 4 - box.top, 0) - Math.max(box.bottom - frame.bottom + 4, 0)
    if (!shift) return
    tooltip.options.offset = [0, shift]
    tooltip.update()
  }

  // The exits known to both sources first: they get their name written, and end up on top.
  const sorted = [...exits].sort((a, b) => Number(b.floor === floor) - Number(a.floor === floor) || Number(!!a.unlisted) - Number(!!b.unlisted))
  const markers = sorted.map((e) => {
    const classes = `exit-${e.side}${e.floor !== floor ? ' is-elsewhere' : ''}${e.unlisted ? ' is-unlisted' : ''}`
    if (e.spot.outline) {
      L.polygon(e.spot.outline.map(([x, z]) => L.latLng(z, x)), { className: `exit-zone ${classes}`, weight: 1.5, interactive: false }).addTo(layer)
    }
    const html = document.createElement('div')
    const name = document.createElement('span')
    name.className = 'exit-name'
    name.textContent = titleOf(t, e)
    html.append(icon(e.side === 'transit' ? ACROSS : OUT), name)
    const marker = L.marker(at(e), {
      icon: L.divIcon({ className: `exit ${classes}`, iconSize: [20, 20], html }),
      zIndexOffset: e.unlisted ? -3000 : -2000,
    }).bindTooltip(() => describe(e), { className: 'map-tip' }).on('tooltipopen', keepInside).addTo(layer)
    return marker.getElement()!
  })

  /** A name is written only where it covers no other name, exit or quest. */
  const declutter = () => {
    const frame = map.getContainer().getBoundingClientRect()
    const taken = [...markers, ...map.getContainer().querySelectorAll('.spot')]
      .map((owner) => ({ owner: owner as Element | null, box: owner.getBoundingClientRect() }))
    for (const marker of markers) {
      const name = marker.querySelector<HTMLElement>('.exit-name')!
      const free = SIDES.some((side) => {
        name.dataset.side = side
        const box = name.getBoundingClientRect()
        // Off screen, nothing to avoid: the name is ready when the map moves.
        const cut = box.left < frame.left !== box.right < frame.left || box.left > frame.right !== box.right > frame.right
        if (cut || taken.some(({ owner, box: o }) => owner !== marker
          && box.right > o.left && box.left < o.right && box.bottom > o.top && box.top < o.bottom)) return false
        taken.push({ owner: null, box })
        return true
      })
      name.classList.toggle('is-hidden', !free)
    }
  }
  declutter()
  map.on('zoomend moveend resize', declutter)
  return () => {
    map.off('zoomend moveend resize', declutter)
    layer.remove()
  }
}
