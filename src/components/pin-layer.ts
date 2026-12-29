import L from 'leaflet'

/** A named marker drawn under the quests: exit, boss... */
export interface Pin {
  at: L.LatLng
  /** On the floor shown. */
  here: boolean
  className: string
  size: number
  icon: Element
  name: string
  /** Gives way to the others when they overlap. */
  quiet?: boolean
  details: () => HTMLElement
  outline?: L.LatLng[]
  /** Exact places around the marker. */
  dots?: Array<{ at: L.LatLng; here: boolean }>
}

/** Where a name may be written around its marker, best first. */
const SIDES = ['right', 'left', 'top', 'bottom']
/** Pins closer than this on screen share their tooltip. */
const NEAR = 12

/** Block of text for a tooltip. */
export function textBlock(heading: string, lines: Array<string | false | undefined>): HTMLElement {
  const box = document.createElement('div')
  const title = document.createElement('b')
  title.textContent = heading
  box.append(title)
  for (const line of lines) {
    if (!line) continue
    const row = document.createElement('div')
    row.textContent = line
    box.append(row)
  }
  return box
}

/** Pins sit under the quest markers, which stay the subject of the map. */
export function drawPins(map: L.Map, pins: Pin[]): () => void {
  const layer = L.layerGroup().addTo(map)
  const describe = (pin: Pin) => {
    const here = map.latLngToContainerPoint(pin.at)
    const box = document.createElement('div')
    box.className = 'pin-details'
    const others = pins.filter((o) => o !== pin && map.latLngToContainerPoint(o.at).distanceTo(here) <= NEAR)
    box.append(...[pin, ...others].map((p) => p.details()))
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

  // The first ones get their name written, and end up on top.
  const sorted = [...pins].sort((a, b) => Number(b.here) - Number(a.here) || Number(!!a.quiet) - Number(!!b.quiet))
  const markers = sorted.map((pin) => {
    const classes = `${pin.className}${pin.here ? '' : ' is-elsewhere'}`
    if (pin.outline) L.polygon(pin.outline, { className: `pin-zone ${classes}`, weight: 1.5, interactive: false }).addTo(layer)
    const dots = (pin.dots ?? []).map((dot) => L.circleMarker(dot.at, {
      radius: 3.5, weight: 1.5, interactive: false, className: `pin-dot ${pin.className}${dot.here ? '' : ' is-elsewhere'}`,
    }).addTo(layer))
    const light = (on: boolean) => { for (const dot of dots) dot.getElement()?.classList.toggle('is-lit', on) }
    const html = document.createElement('div')
    const name = document.createElement('span')
    name.className = 'pin-name'
    name.textContent = pin.name
    html.append(pin.icon, name)
    const marker = L.marker(pin.at, {
      icon: L.divIcon({ className: `pin ${classes}`, iconSize: [pin.size, pin.size], html }),
      zIndexOffset: pin.quiet ? -3000 : -2000,
    }).bindTooltip(() => describe(pin), { className: 'map-tip' })
      .on('tooltipopen', (e) => { keepInside(e); light(true) })
      .on('tooltipclose', () => light(false))
      .addTo(layer)
    return marker.getElement()!
  })

  /** A name is written only where it covers no other name, pin or quest. */
  const declutter = () => {
    const frame = map.getContainer().getBoundingClientRect()
    const taken = [...markers, ...map.getContainer().querySelectorAll('.spot')]
      .map((owner) => ({ owner: owner as Element | null, box: owner.getBoundingClientRect() }))
    for (const marker of markers) {
      const name = marker.querySelector<HTMLElement>('.pin-name')!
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
