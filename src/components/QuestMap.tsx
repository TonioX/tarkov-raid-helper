import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import geometries from '../data/map-geometry.json'
import { floorOf, rotate, type Bounds, type MapGeometry } from '../domain/geometry.ts'
import { objectiveLabel } from '../domain/labels.ts'
import type { PlacedSpot } from '../domain/spots.ts'
import type { BossZone, Exit } from '../domain/types.ts'
import { useI18n, type Messages } from '../i18n/index.tsx'
import { useData } from '../state/data.tsx'
import { EXIT_GROUPS, isShown, useBossesShown, useExitGroups } from '../state/pins.ts'
import { drawPins } from './pin-layer.ts'
import { bossPin, exitPin } from './pins.ts'

interface Props {
  map: string
  name: string
  spots: PlacedSpot[]
  exits: Exit[]
  bossZones: BossZone[]
  /** Quest shown in full while the others fade. */
  quest: string
  objective: string
  /** Changes each time the user asks to see something again. */
  focusKey: string
  onOpen: (slug: string) => void
}

/** Closer than this on screen, spots cannot be told apart by a click. */
const CLICK_RADIUS = 14

const at = (p: { x: number; z: number }) => L.latLng(p.z, p.x)
const toBounds = ([a, b]: Bounds) => L.latLngBounds([a[1], a[0]], [b[1], b[0]])

function gameCrs({ transform: [sx, mx, sy, my], rotation }: MapGeometry): L.CRS {
  const turn = (p: L.LatLng, degrees: number) => {
    const [lng, lat] = rotate(p.lng, p.lat, degrees)
    return L.latLng(lat, lng)
  }
  return L.extend({}, L.CRS.Simple, {
    transformation: new L.Transformation(sx, mx, -sy, my),
    projection: {
      ...L.Projection.LonLat,
      project: (p: L.LatLng) => L.Projection.LonLat.project(turn(p, rotation)),
      unproject: (p: L.Point) => turn(L.Projection.LonLat.unproject(p), -rotation),
    },
  })
}

async function loadSvg(url: string, signal: AbortSignal): Promise<SVGSVGElement> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const doc = new DOMParser().parseFromString(await res.text(), 'image/svg+xml')
  if (doc.documentElement.nodeName !== 'svg') throw new Error('SVG illisible')
  const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement
  // Their class names are generic (.floor, .water): keep them inside the map.
  for (const style of svg.querySelectorAll('style')) style.textContent = `.map-drawing { ${style.textContent} }`
  return svg
}

function label(t: Messages, { quest, objective }: PlacedSpot): HTMLElement {
  const box = document.createElement('div')
  const title = document.createElement('b')
  title.textContent = quest.name
  box.append(title, document.createElement('br'), t.mapsView.detail(objectiveLabel(t, objective.type), objective.text))
  return box
}

export default function QuestMap({ map: slug, name, spots, exits, bossZones, quest, objective, focusKey, onOpen }: Props) {
  const geometry = (geometries as unknown as Record<string, MapGeometry | undefined>)[slug]
  const { lang, t } = useI18n()
  const { items } = useData()
  const { groups, toggle } = useExitGroups()
  const bosses = useBossesShown()
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<L.Map | null>(null)
  const [svg, setSvg] = useState<SVGSVGElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [floor, setFloor] = useState(-1)
  const open = useRef(onOpen)
  useEffect(() => { open.current = onOpen })

  const placed = useMemo(
    () => (geometry ? spots.map((s) => ({ ...s, floor: floorOf(geometry, s.spot) })) : []),
    [geometry, spots],
  )

  useEffect(() => {
    if (!geometry || !box.current) return
    const bounds = toBounds(geometry.bounds)
    const m = L.map(box.current, {
      crs: gameCrs(geometry),
      zoomSnap: 0.25,
      attributionControl: false,
      maxZoom: geometry.maxZoom + 1,
      zoomControl: false,
    })
    m.fitBounds(bounds)
    m.setMinZoom(m.getZoom() - 0.5)
    m.setMaxBounds(bounds.pad(0.4))
    // The drawing arrives late: without a pane of its own, it would cover the zones.
    m.createPane('drawing').style.zIndex = '250'
    const resize = new ResizeObserver(() => m.invalidateSize())
    resize.observe(box.current)
    setMap(m)

    const abort = new AbortController()
    if (geometry.svg) {
      loadSvg(import.meta.env.BASE_URL + geometry.svg, abort.signal)
        .then((el) => {
          if (abort.signal.aborted) return
          L.svgOverlay(el, bounds, { className: 'map-drawing', pane: 'drawing' }).addTo(m)
          setSvg(el)
        })
        .catch(() => { if (!abort.signal.aborted) setFailed(true) })
    }
    return () => {
      abort.abort()
      resize.disconnect()
      m.remove()
      setMap(null)
      setSvg(null)
    }
  }, [geometry])

  useEffect(() => {
    if (!map) return
    const zoom = L.control.zoom({
      position: 'bottomleft', zoomInTitle: t.mapsView.zoomIn, zoomOutTitle: t.mapsView.zoomOut,
    }).addTo(map)
    return () => { zoom.remove() }
  }, [map, t])

  // Background for the chosen floor. The base level stays visible underneath.
  useEffect(() => {
    if (!geometry || !map) return
    const source = geometry.floors[floor]?.source
    if (geometry.svg) {
      for (const group of svg?.querySelectorAll<SVGGElement>(':scope > g[id]') ?? []) {
        const belongs = (id?: string) => group.id === id || group.dataset.keepWithGroup === id
        const base = belongs(geometry.base.source)
        group.style.display = base || (source && belongs(source)) ? '' : 'none'
        group.style.opacity = base && source ? '0.35' : ''
      }
      return
    }
    const options = { tileSize: geometry.tileSize, maxNativeZoom: geometry.maxZoom, minZoom: 0, bounds: toBounds(geometry.bounds) }
    const layers = [L.tileLayer(geometry.base.source, { ...options, opacity: source ? 0.35 : 1 })]
    if (source) layers.push(L.tileLayer(source, options))
    // Tiles missing at the edges are normal: only a map without any is a failure.
    let loaded = false
    for (const layer of layers) {
      layer.on('tileerror', () => { if (!loaded) setFailed(true) })
      layer.on('tileload', () => { loaded = true; setFailed(false) })
      layer.addTo(map)
    }
    return () => { for (const layer of layers) layer.remove() }
  }, [geometry, map, svg, floor])

  const pins = useMemo(() => (geometry ? [
    ...exits.filter((e) => isShown(e, groups)).map((e) => exitPin(e, geometry, floor, t, items)),
    ...(bosses.shown ? bossZones : []).map((z) => bossPin(z, slug, geometry, floor, t)),
  ] : []), [geometry, slug, exits, groups, bossZones, bosses.shown, floor, t, items])

  // Zones and markers.
  useEffect(() => {
    if (!map) return
    const layer = L.layerGroup().addTo(map)

    const pick = (clicked: PlacedSpot, e: L.LeafletMouseEvent) => {
      L.DomEvent.stop(e)
      const here = map.latLngToContainerPoint(at(clicked.spot))
      const quests = new Map([[clicked.quest.slug, clicked.quest]])
      for (const s of placed) {
        if (map.latLngToContainerPoint(at(s.spot)).distanceTo(here) <= CLICK_RADIUS) quests.set(s.quest.slug, s.quest)
      }
      if (quests.size === 1) { open.current(clicked.quest.slug); return }
      const list = document.createElement('ul')
      for (const q of quests.values()) {
        const button = document.createElement('button')
        button.textContent = q.name
        button.onclick = () => { map.closePopup(); open.current(q.slug) }
        const item = document.createElement('li')
        item.append(button)
        list.append(item)
      }
      L.popup({ className: 'map-popup' }).setLatLng(at(clicked.spot)).setContent(list).openOn(map)
    }

    for (const s of placed) {
      const own = s.quest.slug === quest
      const classes = [
        `is-${s.status}`,
        own ? 'is-own' : quest ? 'is-faded' : '',
        s.objective.id === objective ? 'is-focus' : '',
        s.floor !== floor ? 'is-elsewhere' : '',
      ].filter(Boolean).join(' ')
      if (s.spot.outline) {
        L.polygon(s.spot.outline.map(([x, z]) => L.latLng(z, x)), { className: `zone ${classes}`, weight: 1.5 })
          .on('click', (e) => pick(s, e)).bindTooltip(() => label(t, s), { sticky: true, className: 'map-tip' }).addTo(layer)
      }
      const size = own ? 26 : 14
      L.marker(at(s.spot), {
        icon: L.divIcon({ className: `spot ${classes}`, iconSize: [size, size], html: own ? String(s.rank) : '' }),
        // The list under the map offers the same quests to the keyboard.
        keyboard: false,
        zIndexOffset: own ? 1000 : 0,
      }).on('click', (e) => pick(s, e)).bindTooltip(() => label(t, s), { className: 'map-tip' }).addTo(layer)
    }
    return () => { layer.remove() }
  }, [map, placed, quest, objective, floor, t])

  // After the quest markers, whose places the names of the pins avoid.
  useEffect(() => (map ? drawPins(map, pins) : undefined), [map, pins, placed, quest])

  // Bring the requested quest or objective into view, once per request.
  const target = `${quest}/${objective}`
  const last = useRef({ map: null as L.Map | null, target: '/', focusKey: '' })
  useEffect(() => {
    if (!map) return
    const before = last.current
    const same = before.map === map && before.target === target && (!focusKey || before.focusKey === focusKey)
    last.current = { map, target, focusKey }
    if (same || !quest) return
    const own = placed.filter((s) => s.quest.slug === quest)
    const wanted = objective ? own.filter((s) => s.objective.id === objective) : own
    const shown = wanted.length ? wanted : own
    if (!shown.length) return
    setFloor(shown[0]!.floor)
    map.invalidateSize()
    const area = L.latLngBounds(shown.flatMap((s) =>
      [at(s.spot), ...(s.spot.outline ?? []).map(([x, z]) => L.latLng(z, x))]))
    const maxZoom = Math.min(map.getMaxZoom(), map.getMinZoom() + 2.5)
    const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches
    map.fitBounds(area, { padding: [60, 60], maxZoom, animate })
    if (objective) box.current?.scrollIntoView({ block: 'nearest', behavior: animate ? 'smooth' : 'auto' })
  }, [map, target, focusKey, quest, objective, placed])

  if (!geometry) return <p className="hint">{t.mapsView.noBackground(name)}</p>

  // Highest first, the base level sitting above every underground floor.
  const lowest = (index: number) => geometry.floors[index]!.extents[0]?.height[0] ?? 0
  const upper = geometry.floors.map((_, i) => i).filter((i) => !geometry.floors[i]!.below)
  const below = geometry.floors.map((_, i) => i).filter((i) => geometry.floors[i]!.below)
  const top = (list: number[]) => list.sort((p, q) => lowest(q) - lowest(p))
  const floors = [...top(upper), -1, ...top(below)]
    .map((index) => ({ index, name: (geometry.floors[index] ?? geometry.base).name[lang] }))

  return (
    <div className="map-frame">
      <div ref={box} className="map-canvas" role="region" aria-label={t.mapsView.region(name)} />
      {floors.length > 1 && (
        <div className="map-floors" role="group" aria-label={t.mapsView.floors}>
          {floors.map((f) => (
            <button key={f.index} aria-pressed={floor === f.index} onClick={() => setFloor(f.index)}>
              <span>{f.name}</span>
              <span className="rail-count">{placed.filter((s) => s.floor === f.index).length || ''}</span>
            </button>
          ))}
        </div>
      )}
      {(exits.length > 0 || bossZones.length > 0) && (
        <div className="map-pins" role="group" aria-label={t.mapsView.shown}>
          {exits.length > 0 && <span>{t.exits.title}</span>}
          {EXIT_GROUPS.filter((g) => exits.some((e) => isShown(e, [g]))).map((g) => (
            <button key={g} className={`exit-${g}`} aria-pressed={groups.includes(g)} onClick={() => toggle(g)}>
              {t.exits.groups[g]}
            </button>
          ))}
          {bossZones.length > 0 && (
            <button className="pin-boss" aria-pressed={bosses.shown} onClick={bosses.toggle}>{t.bosses.title}</button>
          )}
        </div>
      )}
      {failed && <p className="map-error" role="alert">{t.mapsView.failed}</p>}
      <p className="map-credit">
        {t.mapsView.credit}<a href={geometry.authorLink}>{geometry.author}</a>, tarkov.dev
        {geometry.svg && <>, <a href={t.mapsView.licence}>CC BY-NC-SA 4.0</a></>}
      </p>
    </div>
  )
}
