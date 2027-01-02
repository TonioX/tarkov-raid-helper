import '@fontsource/electrolize/latin-400.css'
import '../styles/roll.css'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useLocation } from 'react-router'
import { RaidBrief } from '../components/RaidBrief.tsx'
import { ejectCasings } from '../components/casings.ts'
import { KnifeSlot } from '../components/KnifeSlot.tsx'
import { large } from '../components/Kit.tsx'
import { Reel, reducedMotion } from '../components/Reel.tsx'
import { Segmented } from '../components/Segmented.tsx'
import type { GearData, GearItem } from '../domain/gear.ts'
import type { Placed, Size } from '../domain/pack.ts'
import { ANY_MAP } from '../domain/filter.ts'
import { bestOffer, planRaid } from '../domain/raid.ts'
import { luggageOf, parcelsOf } from '../domain/luggage.ts'
import { objectivesOn } from '../domain/spots.ts'
import {
  AMMO_OF, cheapest, decodeKit, encodeKit, rarityOf, reelItems, requirementsOf, rollKit, rulesOf, seedOf, standing, stow, supplyOf,
  type Loadout, type Reel as ReelName, type Stowed, type Style,
} from '../domain/roll.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation, useStoryQuests } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useGear } from '../state/gear.ts'
import { useParam } from '../state/params.ts'

type Shown = Exclude<ReelName, 'primaryAmmo' | 'sidearmAmmo' | 'backAmmo' | 'medkit'>

/** Stopping order: small things first, the main weapon last. */
const ORDER: Shown[] = [
  'heavyBleed', 'painkiller', 'fracture', 'grenade', 'surgery', 'backpack', 'eyes', 'face',
  'headset', 'head', 'rig', 'body', 'back', 'sidearm', 'primary',
]
const FIRST_STOP = 700
const STEP = 130
const SUSPENSE = 1100
const DECOYS = 7
const POCKETS: Shown[] = ['heavyBleed', 'painkiller', 'fracture', 'grenade']
const HOTKEYS: Partial<Record<Shown, string>> = { sidearm: '1', primary: '2', back: '3' }

/** A number that climbs to its value each time `run` changes. */
function CountUp({ value, run, format }: { value: number; run: number; format: (v: number) => string }) {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    if (!run || reducedMotion()) { setShown(value); return }
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - start) / 900)
      setShown(value * (1 - (1 - p) ** 3))
      if (p < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [value, run])
  return <>{format(shown)}</>
}

const cellsOf = (item?: GearItem) => (item?.grids ?? []).reduce((sum, [w, h]) => sum + w * h, 0)

/** Compartments of a rig or backpack, with what was stowed in them. */
interface GridsProps {
  grids: Size[]
  layout: Array<[number, number]>
  content: Array<Placed<Stowed>[]>
  spin: number
}

function Grids({ grids, layout, content, spin }: GridsProps) {
  let order = 0
  const columns = Math.max(...grids.map(([w], i) => layout[i]![0] + w))
  const rows = Math.max(...grids.map(([, h], i) => layout[i]![1] + h))
  return (
    <div className="grids" key={spin}>
      <div className="grids-map" style={{ '--columns': columns, '--rows': rows } as CSSProperties}>
      {grids.map(([w, h], i) => (
        <ul key={i} className="grid" style={{ '--w': w, '--h': h, '--col': layout[i]![0], '--row': layout[i]![1] } as CSSProperties}>
          {content[i]?.map(({ item, x, y, size }) => (
            <li
              key={item.key}
              className={['stowed', spin && 'is-dropped', item.quest && 'is-quest'].filter(Boolean).join(' ')}
              title={item.name}
              data-tint={item.tint}
              style={{
                '--across': size[0],
                '--down': size[1],
                gridArea: `${y + 1} / ${x + 1} / span ${size[1]} / span ${size[0]}`,
                animationDelay: `${order++ * 70}ms`,
              } as CSSProperties}
            >
              <img src={large(item.icon)} alt="" className={size[0] === item.size[0] ? undefined : 'is-turned'} />
              <span className="stowed-name">{item.short}</span>
              {item.note && <span className="stowed-note">{item.note}</span>}
            </li>
          ))}
        </ul>
      ))}
      </div>
    </div>
  )
}

function Machine({ gear }: { gear: GearData }) {
  const { t } = useI18n()
  const { traderBySlug, mapBySlug, graph, items } = useData()
  const now = useSituation()
  const { get, set } = useParam()
  const [kit, setKit] = useState<Loadout | null>(() => decodeKit(get('kit'), gear))
  const [locks, setLocks] = useState<ReadonlySet<Shown>>(new Set())
  const [spin, setSpin] = useState(0)
  const [turning, setTurning] = useState<ReadonlySet<ReelName>>(new Set())
  const [rolling, setRolling] = useState(false)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const running = useRef(new Set<Animation>()).current
  const landed = useRef(0)
  const stage = useRef<HTMLDivElement>(null)

  const everything = get('stock') === 'tout'
  const style = (['poor', 'solid', 'chad'] as const).find((s) => s === get('style')) ?? 'any'
  const offer = (item: GearItem) => (everything ? cheapest(item) : bestOffer(now, item))
  const map = mapBySlug.get(get('raid'))
  const selection = get('quetes')
  const chapters = useStoryQuests()
  const entries = useMemo(() => (map ? selection.split(',').flatMap((slug) => graph.bySlug.get(slug) ?? chapters.find((q) => q.slug === slug) ?? [])
    .map((quest) => ({ quest, objectives: [...objectivesOn(quest, map.slug), ...objectivesOn(quest, ANY_MAP)] })) : []),
  [map, selection, graph])
  const plan = useMemo(() => (map ? planRaid(entries, gear, now, 'best') : null), [map, entries, gear, now])
  const parcels = useMemo(() => (map ? parcelsOf(luggageOf(entries, map), items) : []), [map, entries, items])
  const requirements = useMemo(() => (plan ? requirementsOf(plan) : []), [plan])
  const byId = useMemo(() => new Map(gear.items.map((i) => [i.id, i])), [gear])
  const item = (reel: ReelName) => byId.get(kit?.[reel] ?? '')

  const decoys = useMemo(() => Object.fromEntries(ORDER.map((reel) => {
    const items = reelItems(gear, reel)
    const step = Math.max(1, Math.floor(items.length / DECOYS))
    return [reel, Array.from({ length: DECOYS * 2 }, (_, i) => items[((i % DECOYS) * step) % items.length]!)]
  })) as Record<Shown, GearItem[]>, [gear])
  // The weapon reel shows large pictures: have them ready for the first roll.
  useEffect(() => {
    for (const d of decoys.primary.slice(0, DECOYS)) new Image().src = large(d.icon)
  }, [decoys])

  const roll = () => {
    if (rolling) { // Second press: stop everything now.
      for (const animation of [...running]) animation.finish()
      return
    }
    const kept: Loadout = {}
    for (const reel of locks) {
      kept[reel] = kit?.[reel]
      if (reel === 'primary' || reel === 'sidearm' || reel === 'back') kept[AMMO_OF[reel]] = kit?.[AMMO_OF[reel]]
    }
    const next = rollKit({ gear, offer, style, kept, rules: plan ? rulesOf(plan, parcels) : undefined })
    for (const id of [next.primary, next.back, next.body, next.rig, next.head, next.backpack]) {
      if (id) new Image().src = large(byId.get(id)!.icon)
    }
    setKit(next)
    set({ kit: encodeKit(next) })
    setCopied(null)
    const moving = reducedMotion() ? [] : ORDER.filter((r) => !locks.has(r))
    landed.current = moving.length
    setTurning(new Set(moving))
    setRolling(moving.length > 0)
    setSpin((n) => n + 1)
  }

  // Coming from the raid page, the button already asked for a roll.
  const { state } = useLocation()
  const asked = useRef(!!state?.roll && !kit)
  useEffect(() => {
    if (!asked.current) return
    asked.current = false
    roll()
  }) // Reads the first complete render, then never runs again.

  const onLand = (reel: ReelName, element: HTMLElement) => {
    if (!turning.has(reel)) return
    const drawn = item(reel)
    const rarity = drawn && rarityOf(drawn, gear)
    if (reel === 'primary') {
      ejectCasings(element, rarity === 'legendary' ? 34 : rarity === 'elite' ? 22 : 12)
      stage.current?.animate(
        [0, -5, 4, -3, 2, 0].map((x) => ({ transform: `translate(${x}px, ${-x / 2}px)` })),
        { duration: 300 },
      )
    }
    landed.current -= 1
    if (landed.current === 0) setRolling(false)
  }

  const durationOf = (reel: ReelName) => {
    if (!turning.has(reel)) return 0
    const place = ORDER.filter((r) => turning.has(r)).indexOf(reel as Shown)
    return FIRST_STOP + place * STEP + (reel === 'primary' ? SUSPENSE : 0)
  }

  const priceOf = (i: GearItem) => (offer(i) ?? cheapest(i))?.price ?? 0
  const total = [...ORDER, 'medkit' as const].reduce((sum, r) => sum + (item(r) ? priceOf(item(r)!) : 0), 0)
    + (['primary', 'sidearm', 'back'] as const).reduce((sum, r) => {
      const [weapon, ammo] = [item(r), item(AMMO_OF[r])]
      return sum + (weapon && ammo ? priceOf(ammo) * supplyOf(weapon, r).rounds : 0)
    }, 0)
  const seed = kit ? seedOf(kit) : 0
  const rank = kit ? standing(kit, gear) : 0
  const load = useMemo(() => (kit ? stow(kit, gear, parcels) : null), [kit, gear, parcels])
  const armor = item('body') ?? item('rig')
  const gauges = [
    { label: t.roll.protection, value: armor?.power && armor.slot !== 'rig' ? armor.power : 0, max: 6 },
    { label: t.roll.penetration, value: item('primaryAmmo')?.power ?? 0, max: 60 },
    { label: t.roll.storage, value: cellsOf(item('rig')) + cellsOf(item('backpack')), max: 70 },
  ]
  const pick = <T,>(list: readonly T[], shift: number): T => list[(seed >>> shift) % list.length]!
  const done = kit && !rolling

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }

  const slot = (reel: Shown, small = false) => {
    const drawn = item(reel)
    const deal = drawn && (offer(drawn) ?? cheapest(drawn))
    const trader = deal && traderBySlug.get(deal.trader)
    const rarity = drawn && rarityOf(drawn, gear)
    const ammo = reel === 'primary' || reel === 'sidearm' || reel === 'back' ? item(AMMO_OF[reel]) : undefined
    return (
      <Reel
        key={reel}
        reel={reel}
        label={t.roll.slots[reel]!}
        item={drawn}
        rarity={rarity}
        decoys={decoys[reel]}
        spin={spin}
        duration={durationOf(reel)}
        locked={locks.has(reel)}
        onLock={() => setLocks((old) => {
          const next = new Set(old)
          if (!next.delete(reel)) next.add(reel)
          return next
        })}
        onLand={onLand}
        running={running}
        hotkey={HOTKEYS[reel]}
        small={small}
      >
        {drawn && ammo && (
          <p className="slot-ammo" title={`${ammo.name}, ${t.raid.penetration(ammo.power)}`}>
            {drawn.caliber?.replace('Caliber', '')}<br />
            <span>{ammo.short}</span>
          </p>
        )}
        {drawn?.magazine && ammo && (
          <p className="slot-count"><b>{drawn.magazine.capacity}</b>/{drawn.magazine.capacity}</p>
        )}
        {drawn && !small && (
          <p className="slot-deal">
            {rarity !== 'common' && <span className="slot-rarity">{t.roll.rarity[rarity!]}</span>}
            {deal && trader && (
              <span><img src={trader.image} alt={trader.name} title={trader.name} width={16} height={16} /> {t.loyalty(deal.level)} {t.raid.price(deal.price)}</span>
            )}
          </p>
        )}
      </Reel>
    )
  }
  const container = (reel: 'rig' | 'backpack') => {
    const drawn = item(reel)
    return (
      <section className={`container container-${reel}`}>
        <ul>{slot(reel)}</ul>
        {done && drawn?.grids && drawn.layout && load && <Grids grids={drawn.grids} layout={drawn.layout} content={load[reel]} spin={spin} />}
      </section>
    )
  }

  return (
    <div className="content gear-screen" ref={stage}>
      <h1 className="sr-only">{t.roll.title}</h1>
      <div className="gear-top">
        <div>
          <div className="preset">
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M8 3 2 6l2 5 3-1v11h10V10l3 1 2-5-6-3a4 4 0 0 1-8 0Z" fill="currentColor" /></svg>
            <p className={done && spin ? `preset-name rank-${rank} is-new` : `preset-name rank-${rank}`} key={done ? spin : 'wait'}>
              {done ? t.roll.operation(pick(t.roll.nouns, 3), pick(t.roll.adjectives, 11)) : rolling ? '· · ·' : t.roll.preset}
            </p>
            <button onClick={copy} disabled={!done} aria-label={t.roll.share} title={t.roll.share}>
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>
            </button>
          </div>
          <div className="verdict" aria-live="polite">
            {!kit && <p>{t.roll.idle}</p>}
            {rolling && <p>{t.roll.suspense}</p>}
            {done && (
              <div key={spin} className={spin ? 'is-new' : undefined}>
                <p>{pick(t.roll.comments[rank]!, 7)}</p>
                <p className="dare"><b>{t.roll.dare}</b> {pick(t.roll.dares, 17)}</p>
              </div>
            )}
            {copied && <p className="muted">{copied === 'yes' ? t.roll.copied : t.roll.notCopied}</p>}
          </div>
        </div>
        <div className="gear-control">
          <button className={rolling ? 'trigger is-rolling' : 'trigger'} onClick={roll}>
            {rolling ? t.roll.stop : kit ? t.roll.again : t.roll.go}
          </button>
          <div className="roll-options">
            <Segmented label={t.roll.style} value={style}
              options={(['any', 'poor', 'solid', 'chad'] as const).map((s): [Style, string] => [s, t.roll.styles[s]])}
              onChange={(s) => set({ style: s === 'any' ? null : s })} />
            <Segmented label={t.roll.stock} value={everything ? 'all' : 'mine'}
              options={[['mine', t.roll.mine], ['all', t.roll.everything]]}
              onChange={(s) => set({ stock: s === 'all' ? 'tout' : null })} />
          </div>
        </div>
      </div>

      {map && plan && (
        <RaidBrief
          map={map}
          selection={selection}
          plan={plan}
          requirements={requirements}
          parcels={parcels}
          left={done && load ? load.left : null}
          met={done ? (r) => Object.values(kit).some((id) => r.ids.includes(byId.get(id)?.base ?? '')) : null}
          onLeave={() => set({ raid: null, quetes: null })}
        />
      )}

      <div className="gear-panels">
        <div className="doll-panel">
          <svg className="doll" viewBox="0 0 200 400" aria-hidden="true">
            <defs><pattern id="doll-lines" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><path d="M0 0H4" stroke="#fff" strokeWidth="1" opacity=".35" /></pattern></defs>
            <path id="doll-shape" d="M100 8c-17 0-26 12-26 29 0 12 4 21 11 27l-2 12-29 10c-11 4-17 12-20 24L18 196l-9 38c-2 9 9 14 14 6l12-30 21-62 6 50-7 60 4 62-6 62c0 12 26 12 29 1l9-62 9-70 9 70 9 62c3 11 29 11 29-1l-6-62 4-62-7-60 6-50 21 62 12 30c5 8 16 3 14-6l-9-38-16-86c-3-12-9-20-20-24l-29-10-2-12c7-6 11-15 11-27 0-17-9-29-26-29Z" fill="#fff" />
            <path d="M100 8c-17 0-26 12-26 29 0 12 4 21 11 27l-2 12-29 10c-11 4-17 12-20 24L18 196l-9 38c-2 9 9 14 14 6l12-30 21-62 6 50-7 60 4 62-6 62c0 12 26 12 29 1l9-62 9-70 9 70 9 62c3 11 29 11 29-1l-6-62 4-62-7-60 6-50 21 62 12 30c5 8 16 3 14-6l-9-38-16-86c-3-12-9-20-20-24l-29-10-2-12c7-6 11-15 11-27 0-17-9-29-26-29Z" fill="url(#doll-lines)" />
          </svg>
          <ul className="doll-slots">
            {slot('headset')}{slot('head')}{slot('face')}
            <li className={done ? 'slot slot-report is-on' : 'slot slot-report'}>
              <div className="slot-title"><span>{t.roll.report}</span></div>
              <div className="slot-box">
                {gauges.map((g) => (
                  <div className="gauge" key={g.label}>
                    <p><span>{g.label}</span> <b>{done ? <CountUp value={g.value} run={spin} format={(v) => String(Math.round(v))} /> : '–'}</b></p>
                    <div><i style={{ transform: `scaleX(${done ? Math.min(1, g.value / g.max) : 0})` }} /></div>
                  </div>
                ))}
                <p className="report-total" title={t.roll.total}>
                  {done ? <CountUp value={total} run={spin} format={t.raid.price} /> : '–'}
                </p>
              </div>
            </li>
            {slot('body')}{slot('eyes')}
            {slot('primary')}{slot('sidearm')}
            {slot('back')}<KnifeSlot gear={gear} />
          </ul>
        </div>

        <div className="stash">
          {container('rig')}
          <div className="stash-row">
            <section>
              <h2 className="slot-title">{t.roll.pockets}</h2>
              <ul className="pockets">{POCKETS.map((r) => slot(r, true))}</ul>
            </section>
            <section>
              <h2 className="slot-title">{t.roll.special}</h2>
              <ul className="pockets">
                {slot('surgery', true)}
                {[1, 2].map((i) => <li key={i} className="slot is-small is-empty" aria-hidden="true"><div className="slot-box"><span className="slot-spec">SPEC</span></div></li>)}
              </ul>
            </section>
          </div>
          {container('backpack')}
        </div>
      </div>

      <p className="hint gear-help">{t.roll.help}</p>
    </div>
  )
}

export default function GearView() {
  const { t } = useI18n()
  const { gear, failed, retry } = useGear()
  if (gear) return <Machine gear={gear} />
  if (failed) {
    return (
      <div className="notice" role="alert">
        <h1>{t.raid.gearFailed}</h1>
        <button className="button" onClick={retry}>{t.retry}</button>
      </div>
    )
  }
  return <div className="notice" role="status">{t.loading}</div>
}
