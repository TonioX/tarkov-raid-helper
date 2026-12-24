import type { Stats } from '../domain/weapon.ts'
import { useI18n } from '../i18n/index.tsx'

interface Row {
  key: keyof Stats
  /** Full bar. */
  max: number
  better: 'more' | 'less' | null
  digits: number
  unit?: string
}

const ROWS: Row[] = [
  { key: 'ergonomics', max: 100, better: 'more', digits: 1 },
  { key: 'recoilVertical', max: 300, better: 'less', digits: 0 },
  { key: 'recoilHorizontal', max: 700, better: 'less', digits: 0 },
  { key: 'spread', max: 10, better: 'less', digits: 2, unit: 'MOA' },
  { key: 'velocity', max: 1200, better: 'more', digits: 0, unit: 'm/s' },
  { key: 'weight', max: 12, better: 'less', digits: 2, unit: 'kg' },
  { key: 'capacity', max: 100, better: 'more', digits: 0 },
  { key: 'fireRate', max: 1200, better: null, digits: 0 },
  { key: 'sighting', max: 1000, better: null, digits: 0, unit: 'm' },
]

/** Live figures of the build, with the gap to the model it started from. */
export function WeaponStats({ stats, base, preview }: { stats: Stats; base: Stats; preview: boolean }) {
  const { t } = useI18n()
  return (
    <table className={preview ? 'weapon-stats is-preview' : 'weapon-stats'}>
      <caption>{preview ? t.weapon.previewing : t.weapon.stats}</caption>
      <thead className="sr-only"><tr><th>{t.weapon.stat}</th><th>{t.weapon.value}</th><th>{t.weapon.gap}</th></tr></thead>
      <tbody>
        {ROWS.map(({ key, max, better, digits, unit }) => {
          const value = stats[key]
          const from = base[key]
          if (value === null || from === null) return null
          const show = (v: number) => v.toLocaleString(t.locale, { maximumFractionDigits: digits, minimumFractionDigits: digits === 2 ? 2 : 0 })
          const gap = Number((value - from).toFixed(digits))
          const good = better && gap !== 0 && (better === 'more' ? gap > 0 : gap < 0)
          const share = (v: number) => Math.min(1, Math.max(0, v / max))
          return (
            <tr key={key}>
              <th scope="row">
                {t.weapon.stats9[key]}
                <span className="stat-bar" aria-hidden="true">
                  <i style={{ transform: `scaleX(${share(value)})` }} />
                  <b style={{ left: `${share(from) * 100}%` }} />
                </span>
              </th>
              <td>{show(value)}{unit && <small> {unit}</small>}</td>
              <td className={gap === 0 || !better ? 'stat-gap' : good ? 'stat-gap is-better' : 'stat-gap is-worse'}>
                {gap !== 0 && <>{gap > 0 ? '+' : '−'}{show(Math.abs(gap))}{better && <span className="sr-only"> {good ? t.weapon.better : t.weapon.worse}</span>}</>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
