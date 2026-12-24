import '@fontsource/electrolize/latin-400.css'
import '../styles/weapon.css'
import { useCallback, useMemo, useState } from 'react'
import { AmmoLab, COLORS } from '../components/AmmoLab.tsx'
import { PartPicker, picture } from '../components/PartPicker.tsx'
import { WeaponStats } from '../components/WeaponStats.tsx'
import type { Offer } from '../domain/gear.ts'
import { bestOffer } from '../domain/raid.ts'
import {
  closestPreset, decodeBuild, encodeBuild, groups, missing, mount, mounted, partAt, statsOf,
  type PartIndex, type Path, type Tree,
} from '../domain/weapon.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSavedBuilds, useArsenal, type ArsenalData } from '../state/arsenal.ts'
import { useSituation } from '../state/available.ts'
import { useParam } from '../state/params.ts'

interface Build { weapon: number; tree: Tree; ammo: number; plots: Array<number | null> }

/** First weapon shown: common, and with many parts. */
const FIRST = '5447a9cd4bdc2dbd208b4567'
const HISTORY = 30

function Workbench({ data }: { data: ArsenalData }) {
  const { arsenal, names } = data
  const { t, lang } = useI18n()
  const { get, set } = useParam()
  const now = useSituation()
  const [saved, setSaved] = useSavedBuilds()

  const roundOf = (weapon: number, id: string): number => {
    const w = arsenal.weapons[weapon]!
    const wanted = w.ammo.find((a) => arsenal.ammo[a]!.id === id)
    return wanted ?? (w.defaultAmmo !== undefined && w.ammo.includes(w.defaultAmmo) ? w.defaultAmmo : w.ammo[0]!)
  }
  const fresh = (weapon: number, tree?: Tree, ammoId = '', others: string[] = []): Build => {
    const w = arsenal.weapons[weapon]!
    const ammo = roundOf(weapon, ammoId)
    const strongest = [...w.ammo].sort((a, b) => arsenal.ammo[b]!.penetration - arsenal.ammo[a]!.penetration)
    const extra = others.length
      ? others.flatMap((id) => w.ammo.find((a) => arsenal.ammo[a]!.id === id) ?? [])
      : [strongest[0]!, strongest[Math.floor(strongest.length / 2)]!]
    const plots = [...new Set([ammo, ...extra])].slice(0, COLORS.length)
    return { weapon, tree: tree ?? w.presets[0]!.tree, ammo, plots: COLORS.map((_, i) => plots[i] ?? null) }
  }
  const [build, setBuild] = useState<Build>(() => {
    const shared = decodeBuild(arsenal, get('build'))
    const compared = get('courbes').split('.').filter(Boolean)
    if (shared) return fresh(shared.weapon, shared.tree, get('balle'), compared)
    return fresh(Math.max(0, arsenal.weapons.findIndex((w) => w.id === FIRST)))
  })
  const [past, setPast] = useState<Build[]>([])
  const [base, setBase] = useState<{ tree: Tree; ammo: number }>(() => ({ tree: arsenal.weapons[build.weapon]!.presets[0]!.tree, ammo: build.ammo }))
  const [place, setPlace] = useState<Path | null>(null)
  const [preview, setPreview] = useState<PartIndex | null | undefined>(undefined)
  const [noted, setNoted] = useState('')
  const [name, setName] = useState('')

  const weapon = arsenal.weapons[build.weapon]!
  const change = (next: Build, remember = true) => {
    if (remember) setPast((p) => [...p.slice(-HISTORY), build])
    setBuild(next)
    setPreview(undefined)
    setNoted('')
    set({
      build: encodeBuild(arsenal, arsenal.weapons[next.weapon]!, next.tree),
      balle: arsenal.ammo[next.ammo]!.id,
      courbes: next.plots.flatMap((p) => (p === null ? [] : arsenal.ammo[p]!.id)).join('.'),
    })
  }
  const start = (index: number, tree?: Tree) => {
    const next = fresh(index, tree)
    setBase({ tree: next.tree, ammo: next.ammo })
    setPlace(null)
    change(next)
  }

  const offerOf = useCallback((item: { offers?: Offer[] }) => (item.offers ? bestOffer(now, { offers: item.offers }) : undefined), [now])
  const shownTree = place && preview !== undefined ? mount(arsenal, build.tree, place, preview) : build.tree
  const ammo = arsenal.ammo[build.ammo]!
  const stats = statsOf(arsenal, weapon, shownTree, ammo)
  const baseStats = statsOf(arsenal, weapon, base.tree, arsenal.ammo[base.ammo])
  const closest = closestPreset(weapon, build.tree)
  const holes = missing(arsenal, weapon, build.tree)
  const bill = useMemo(() => {
    const items = [weapon, ...mounted(build.tree).map((m) => arsenal.parts[m.part]!)]
    const offers = items.map(offerOf)
    return { total: offers.reduce((sum, o) => sum + (o?.price ?? 0), 0), absent: offers.filter((o) => !o).length, count: items.length }
  }, [weapon, build.tree, arsenal, offerOf])

  const kinds = useMemo(() => {
    const byKind = new Map<string, number[]>()
    arsenal.weapons.forEach((w, i) => byKind.set(w.kind, [...(byKind.get(w.kind) ?? []), i]))
    return [...byKind].map(([kind, list]) => ({
      label: names.kinds[kind] ?? kind,
      list: list.sort((a, b) => names.weapons[a]![1].localeCompare(names.weapons[b]![1], lang, { numeric: true })),
    })).sort((a, b) => a.label.localeCompare(b.label, lang))
  }, [arsenal, names, lang])

  const load = (index: number) => {
    // The loaded round takes over the color of the previous one, unless already drawn.
    const plots = build.plots.includes(index) ? build.plots
      : build.plots.includes(null) ? build.plots.map((p, i) => (i === build.plots.indexOf(null) ? index : p))
        : build.plots.map((p) => (p === build.ammo ? index : p))
    change({ ...build, ammo: index, plots })
  }
  const plot = (index: number) => {
    const at = build.plots.indexOf(index)
    const free = build.plots.indexOf(null)
    if (at < 0 && free < 0) return
    change({ ...build, plots: build.plots.map((p, i) => (at >= 0 ? (i === at ? null : p) : i === free ? index : p)) }, false)
  }
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      setNoted(t.roll.copied)
    } catch {
      setNoted(t.roll.notCopied)
    }
  }
  const keep = () => {
    const title = name.trim() || names.weapons[build.weapon]![1]
    const entry = { name: title, code: encodeBuild(arsenal, weapon, build.tree), ammo: ammo.id }
    setSaved([...saved.filter((b) => b.name !== title), entry])
    setName('')
    setNoted(t.weapon.savedAs(title))
  }
  const slotAt = (path: Path) => {
    const owner = path.slice(0, -1)
    return groups(arsenal, weapon, build.tree).find((g) => g.path.join() === owner.join())?.slots[path.at(-1)!]
  }
  const open = place && slotAt(place)

  return (
    <div className="content workbench">
      <h1 className="sr-only">{t.weapon.title}</h1>
      <div className="bench-bar">
        <label className="select">
          <span>{t.weapon.weapon}</span>
          <select value={build.weapon} onChange={(e) => start(Number(e.target.value))}>
            {kinds.map((k) => (
              <optgroup key={k.label} label={k.label}>
                {k.list.map((i) => <option key={i} value={i}>{names.weapons[i]![1]}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="select">
          <span>{t.weapon.model}</span>
          <select value={closest?.exact ? closest.id : ''} onChange={(e) => {
            const preset = weapon.presets.find((p) => p.id === e.target.value)
            if (preset) start(build.weapon, preset.tree)
          }}>
            {!closest?.exact && <option value="">{t.weapon.custom}</option>}
            {weapon.presets.map((p) => <option key={p.id} value={p.id}>{names.presets[p.id]}</option>)}
          </select>
        </label>
        <button className="button" disabled={!past.length} onClick={() => {
          const last = past.at(-1)!
          setPast(past.slice(0, -1))
          setPlace(null)
          if (last.weapon !== build.weapon) setBase({ tree: arsenal.weapons[last.weapon]!.presets[0]!.tree, ammo: last.ammo })
          change(last, false)
        }}>{t.weapon.undo}</button>
        <button className="button" onClick={share}>{t.weapon.share}</button>
        <form onSubmit={(e) => { e.preventDefault(); keep() }}>
          <input value={name} maxLength={40} placeholder={t.weapon.buildName} aria-label={t.weapon.buildName} onChange={(e) => setName(e.target.value)} />
          <button className="button">{t.weapon.save}</button>
        </form>
        {noted && <span className="muted" role="status">{noted}</span>}
      </div>
      {saved.length > 0 && (
        <ul className="saved-builds" aria-label={t.weapon.mine2}>
          {saved.map((b) => (
            <li key={b.name}>
              <button className="text-button" onClick={() => {
                const found = decodeBuild(arsenal, b.code)
                if (!found) { setNoted(t.weapon.lost(b.name)); return }
                setPlace(null)
                setBase({ tree: arsenal.weapons[found.weapon]!.presets[0]!.tree, ammo: roundOf(found.weapon, b.ammo) })
                change(fresh(found.weapon, found.tree, b.ammo))
              }}>{b.name}</button>
              <button className="saved-remove" aria-label={t.weapon.forget(b.name)} title={t.weapon.forget(b.name)}
                onClick={() => { if (confirm(t.weapon.forgetSure(b.name))) setSaved(saved.filter((s) => s !== b)) }}>×</button>
            </li>
          ))}
        </ul>
      )}

      <div className="bench">
        <div className="bench-main">
          <figure className="weapon-figure">
            <img key={closest?.id} src={picture(closest?.id ?? weapon.id)} alt="" onError={(e) => {
              const fallback = picture(weapon.id)
              if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback
            }} />
            <figcaption>
              <b>{names.weapons[build.weapon]![0]}</b>
              <span>{weapon.caliber.replace('Caliber', '')}, {names.ammo[build.ammo]![1]}</span>
              {closest && !closest.exact && <span className="muted">{t.weapon.nearPicture(names.presets[closest.id]!)}</span>}
            </figcaption>
          </figure>
          {holes.length > 0 && <p className="warning" role="alert">{t.weapon.incomplete([...new Set(holes)].map((h) => names.slots[h]).join(', '))}</p>}

          {place && open ? (
            <PartPicker
              key={place.join('.')}
              data={data} weapon={weapon} tree={build.tree} path={place} slot={open} offerOf={offerOf}
              onPreview={setPreview}
              onPick={(part) => { change({ ...build, tree: mount(arsenal, build.tree, place, part) }); setPlace(null) }}
              onClose={() => { setPlace(null); setPreview(undefined) }}
            />
          ) : <div className="slot-groups">{groups(arsenal, weapon, build.tree).map((g) => (
            <section key={g.path.join('.') || 'root'} className="slot-group">
              <h2 title={g.owner === null ? undefined : names.parts[g.owner]![0]}>{g.owner === null ? names.weapons[build.weapon]![1] : t.weapon.on(names.parts[g.owner]![1])}</h2>
              <ul>
                {g.slots.map((s, i) => {
                  const path = [...g.path, i]
                  const part = partAt(build.tree, path)
                  return (
                    <li key={i}>
                      <button className={part === undefined ? (s.required ? 'bench-slot is-empty is-required' : 'bench-slot is-empty') : 'bench-slot'}
                        onClick={() => setPlace(path)}>
                        <span className="bench-slot-name">{names.slots[s.name]}</span>
                        {part === undefined
                          ? <span className="bench-plus" aria-hidden="true">+</span>
                          : <img src={picture(arsenal.parts[part]!.id)} alt="" loading="lazy" />}
                        <span className="bench-part">{part === undefined ? t.weapon.empty(arsenal.lists[s.list]!.length) : names.parts[part]![1]}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}</div>}
        </div>

        <aside className="bench-side">
          <WeaponStats stats={stats} base={baseStats} preview={shownTree !== build.tree} />
          <dl className="bench-bill">
            <div><dt>{t.weapon.modes}</dt><dd>{weapon.modes.map((m) => t.weapon.fireModes[m] ?? m).join(', ')}</dd></div>
            <div><dt>{t.weapon.cost}</dt><dd><b>{t.raid.price(bill.total)}</b></dd></div>
          </dl>
          {bill.absent > 0 && <p className="hint">{t.weapon.absent(bill.absent, bill.count)}</p>}
          <p className="hint">{t.weapon.statsHelp}</p>
        </aside>
      </div>

      <AmmoLab key={weapon.id} data={data} weapon={weapon} tree={build.tree} loaded={build.ammo} plots={build.plots} offerOf={offerOf}
        onLoad={load} onPlot={plot} />
    </div>
  )
}

export default function WeaponView() {
  const { t } = useI18n()
  const { data, failed, retry } = useArsenal()
  if (data) return <Workbench data={data} />
  if (failed) {
    return (
      <div className="notice" role="alert">
        <h1>{t.weapon.failed}</h1>
        <button className="button" onClick={retry}>{t.retry}</button>
      </div>
    )
  }
  return <div className="notice" role="status">{t.loading}</div>
}
