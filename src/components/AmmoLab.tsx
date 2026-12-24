import { useMemo, useState } from 'react'
import { penetrationChance, powerLeft, speedsAt } from '../domain/ballistics.ts'
import type { Offer } from '../domain/gear.ts'
import { muzzleVelocity, type Tree, type Weapon } from '../domain/weapon.ts'
import { useI18n } from '../i18n/index.tsx'
import type { ArsenalData } from '../state/arsenal.ts'
import { useData } from '../state/data.tsx'
import { RangeChart } from './RangeChart.tsx'
import { Segmented } from './Segmented.tsx'

/** Validated on the page background; a round keeps its color whatever is drawn next to it. */
export const COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500']

type Metric = 'penetration' | 'chance' | 'damage' | 'speed'
const METRICS: Metric[] = ['penetration', 'chance', 'damage', 'speed']
const CLASSES = [1, 2, 3, 4, 5, 6]
const RANGES = [100, 300, 600, 1000]

const usualRange = (kind: string) =>
  (/sniper|marksman/.test(kind) ? 600 : /handgun|pistol|shotgun|smg/.test(kind) ? 100 : 300)

interface Props {
  data: ArsenalData
  weapon: Weapon
  tree: Tree
  /** Round in the magazine. */
  loaded: number
  /** Rounds on the chart, one per color. */
  plots: Array<number | null>
  offerOf: (ammo: { offers?: Offer[] }) => Offer | undefined
  onLoad: (ammo: number) => void
  onPlot: (ammo: number) => void
}

export function AmmoLab({ data: { arsenal, names }, weapon, tree, loaded, plots, offerOf, onLoad, onPlot }: Props) {
  const { t } = useI18n()
  const { traderBySlug } = useData()
  const [metric, setMetric] = useState<Metric>('penetration')
  const [armor, setArmor] = useState(4)
  const [chosenRange, setRange] = useState<number | null>(null)
  const range = chosenRange ?? usualRange(weapon.kind)

  const flights = useMemo(() => {
    const distances = Array.from({ length: 101 }, (_, i) => (i * range) / 100)
    return new Map(weapon.ammo.map((index) => {
      const ammo = arsenal.ammo[index]!
      const muzzle = muzzleVelocity(arsenal, weapon, tree, ammo)
      const speeds = speedsAt(muzzle, ammo.coefficient, distances)
      return [index, { muzzle, speeds, left: speeds.map((v) => powerLeft(v, muzzle)) }]
    }))
  }, [arsenal, weapon, tree, range])
  const distances = useMemo(() => Array.from({ length: 101 }, (_, i) => (i * range) / 100), [range])

  const read = (index: number, kind: Metric, i: number): number => {
    const ammo = arsenal.ammo[index]!
    const f = flights.get(index)!
    if (kind === 'speed') return f.speeds[i]!
    if (kind === 'damage') return ammo.damage * ammo.projectiles * f.left[i]!
    const penetration = ammo.penetration * f.left[i]!
    return kind === 'penetration' ? penetration : penetrationChance(penetration, armor) * 100
  }
  const digits = metric === 'penetration' ? 1 : 0
  const format = (v: number) =>
    `${v.toLocaleString(t.locale, { maximumFractionDigits: digits })}${metric === 'chance' ? ' %' : ''}`
  const series = plots.flatMap((index, slot) => (index === null || !flights.has(index) ? [] : [{
    key: arsenal.ammo[index]!.id, name: names.ammo[index]![1], color: COLORS[slot]!, values: distances.map((_, i) => read(index, metric, i)),
  }]))
  const title = metric === 'chance' ? t.weapon.chanceTitle(armor) : t.weapon.metricTitles[metric]!
  const sorted = useMemo(
    () => [...weapon.ammo].sort((a, b) => arsenal.ammo[b]!.penetration - arsenal.ammo[a]!.penetration || arsenal.ammo[b]!.damage - arsenal.ammo[a]!.damage),
    [weapon, arsenal],
  )
  const full = plots.every((p) => p !== null)
  const marks = [0, 25, 50, 75, 100]

  return (
    <section className="ammo-lab">
      <div className="lab-head">
        <h2>{title}</h2>
        <Segmented label={t.weapon.metric} value={metric} onChange={setMetric}
          options={METRICS.map((m) => [m, t.weapon.metrics[m]] as const)} />
        {metric === 'chance' && (
          <Segmented label={t.weapon.armor} value={String(armor)} onChange={(v) => setArmor(Number(v))} showLabel
            options={CLASSES.map((c) => [String(c), String(c)] as const)} />
        )}
        <Segmented label={t.weapon.range} value={String(range)} onChange={(v) => setRange(Number(v))} showLabel
          options={RANGES.map((r) => [String(r), `${r} m`] as const)} />
      </div>

      <RangeChart title={title} distances={distances} series={series} format={format} top={metric === 'chance' ? 100 : undefined}
        references={metric === 'penetration' ? CLASSES.map((c) => ({ value: c * 10, label: t.weapon.classLine(c) })) : []} />
      <ul className="chart-legend">
        {series.map((s) => <li key={s.key}><i style={{ background: s.color }} />{s.name}</li>)}
      </ul>
      <details className="detail">
        <summary>{t.weapon.asTable}</summary>
        <table className="data-table">
          <thead><tr><th>{t.weapon.round}</th>{marks.map((i) => <th key={i}>{distances[i]} m</th>)}</tr></thead>
          <tbody>
            {series.map((s) => <tr key={s.key}><th scope="row">{s.name}</th>{marks.map((i) => <td key={i}>{format(s.values[i]!)}</td>)}</tr>)}
          </tbody>
        </table>
      </details>
      <p className="hint">{t.weapon.chartHelp}</p>

      <h2>{t.weapon.rounds} <span>{sorted.length}</span></h2>
      <div className="table-scroll">
        <table className="data-table ammo-table">
          <thead>
            <tr>
              <th>{t.weapon.plot}</th><th>{t.weapon.load}</th><th>{t.weapon.round}</th><th>{t.weapon.metrics.penetration}</th>
              <th>{t.weapon.farPenetration(range)}</th><th>{t.weapon.metrics.damage}</th><th>{t.weapon.armorDamage}</th>
              <th>{t.weapon.metrics.speed}</th><th>{t.weapon.sorts.recoil}</th><th>{t.weapon.best}</th><th>{t.weapon.sorts.price}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((index) => {
              const ammo = arsenal.ammo[index]!
              const [name, short] = names.ammo[index]!
              const slot = plots.indexOf(index)
              const offer = offerOf(ammo)
              const pierced = CLASSES.filter((c) => penetrationChance(ammo.penetration, c) >= 0.8).at(-1)
              const recoil = (ammo.recoil ?? 0) * 100
              return (
                <tr key={ammo.id} className={index === loaded ? 'is-loaded' : undefined}>
                  <td>
                    <label className="plot-box" style={slot >= 0 ? { background: COLORS[slot] } : undefined}>
                      <input type="checkbox" checked={slot >= 0} disabled={index === loaded || (slot < 0 && full)}
                        onChange={() => onPlot(index)} aria-label={t.weapon.plotRound(short)} />
                    </label>
                  </td>
                  <td><input type="radio" name="loaded" checked={index === loaded} onChange={() => onLoad(index)} aria-label={t.weapon.loadRound(short)} /></td>
                  <th scope="row" title={name}><img src={`https://assets.tarkov.dev/${ammo.id}-icon.webp`} alt="" loading="lazy" width={30} height={30} />{short}</th>
                  <td><b>{ammo.penetration}</b></td>
                  <td>{read(index, 'penetration', 100).toLocaleString(t.locale, { maximumFractionDigits: 1 })}</td>
                  <td>{ammo.projectiles > 1 ? `${ammo.projectiles} × ${ammo.damage}` : ammo.damage}</td>
                  <td>{ammo.armorDamage}</td>
                  <td>{Math.round(flights.get(index)!.muzzle)}</td>
                  <td>{recoil ? `${recoil > 0 ? '+' : '−'}${Math.abs(recoil).toLocaleString(t.locale, { maximumFractionDigits: 1 })} %` : ''}</td>
                  <td>{pierced ? t.weapon.classLine(pierced) : '–'}</td>
                  <td>{offer ? <>{t.raid.price(offer.price)} <small>{traderBySlug.get(offer.trader)?.name} {t.loyalty(offer.level)}</small></> : <small>{ammo.offers ? t.weapon.locked : t.weapon.notSold}</small>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">{t.weapon.roundsHelp}</p>
    </section>
  )
}
