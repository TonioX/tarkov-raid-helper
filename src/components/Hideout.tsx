import { Fragment, useState } from 'react'
import { ItemChoice } from './ItemRef.tsx'
import { builtLevel, countLevels, nextLevel, startLevel } from '../domain/hideout.ts'
import type { Held } from '../domain/stock.ts'
import type { Station } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useParam } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

type Next = ReturnType<typeof nextLevel>

function Owned({ held, raidOnly, count }: { held?: Held; raidOnly: boolean; count: number }) {
  const { t } = useI18n()
  const usable = held ? held.raid + (raidOnly ? 0 : held.other) : 0
  return usable ? <small className={usable >= count ? 'is-met' : 'is-short'}>{t.hideout.held(usable)}</small> : null
}

function NextLevel({ station, next }: { station: Station; next: Next }) {
  const { t } = useI18n()
  const { traderBySlug } = useData()
  const { setStation, stock } = useProgress()
  if (!next) {
    return <li className="station-next"><h3>{station.name}</h3><p className="hint">{t.hideout.maxHelp}</p></li>
  }
  const { level, plan } = next
  const conditions = [
    ...next.stations.map((r) => ({ text: t.hideout.station(r.station.name, r.level), met: r.met })),
    ...next.traders.map((r) => ({
      text: `${traderBySlug.get(r.trader)?.name ?? r.trader} ${r.kind === 'level' ? t.loyalty(r.value) : `${r.op} ${r.value}`}`,
      met: r.met,
    })),
  ]
  return (
    <li className="station-next">
      <div className="station-head">
        <h3>{t.hideout.station(station.name, level)}</h3>
        <button className="button" onClick={() => setStation(station.slug, level)}>{t.hideout.markBuilt(level)}</button>
      </div>
      <ul className="station-reqs">
        {conditions.map((c) => (
          <li key={c.text}>{c.text} <span className={c.met ? 'is-met' : 'is-unmet'}>{c.met ? t.met : t.unmet}</span></li>
        ))}
        {plan.skills.map((s) => <li key={s.skill}>{t.hideout.skill(s.skill, s.level)}</li>)}
        <li className="muted">{t.hideout.time(plan.time)}</li>
      </ul>
      {plan.items.length ? (
        <ul className="station-items">
          {plan.items.map((r, i) => (
            <li key={i}>
              <ItemChoice ids={[r.item]} />
              <b>
                {t.number(r.count)}
                {r.foundInRaid && <small>{t.hideout.inRaid}</small>}
                <Owned held={stock[r.item]} raidOnly={!!r.foundInRaid} count={r.count} />
              </b>
            </li>
          ))}
        </ul>
      ) : <p className="hint">{t.hideout.noItems}</p>}
    </li>
  )
}

/** Levels built by the player, and what each station asks next. */
export function Hideout({ open }: { open: boolean }) {
  const { t } = useI18n()
  const { hideout: stations } = useData()
  const { hideout: levels, setStation } = useProgress()
  const now = useSituation()
  const { get, set } = useParam()
  const selected = get('station')
  const [shown, setShown] = useState(open || !!selected)
  const { built, total } = countLevels(stations, levels)
  return (
    <details className="hideout" open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary>{t.hideout.title}<span>{t.hideout.built(built, total)}</span></summary>
      <p className="hint">{t.hideout.help}</p>
      <ul className="stations">
        {stations.map((station) => {
          const level = builtLevel(station, levels)
          const next = nextLevel(station, stations, levels, now)
          const isOpen = selected === station.slug
          const start = startLevel(station)
          return (
            <Fragment key={station.slug}>
              <li className={isOpen ? 'station is-open' : 'station'}>
                <button aria-expanded={isOpen} onClick={() => set({ station: isOpen ? null : station.slug })}>
                  <img src={station.image} alt="" loading="lazy" width={40} height={40} />
                  <span>
                    {station.name}
                    {!next ? <small>{t.hideout.max}</small>
                      : next.ready ? <small className="is-ready">{t.hideout.ready}</small>
                        : <small>{t.locked}</small>}
                  </span>
                </button>
                <select
                  aria-label={t.hideout.levelOf(station.name)}
                  title={t.hideout.levelOf(station.name)}
                  value={level}
                  onChange={(e) => setStation(station.slug, Number(e.target.value))}
                >
                  {Array.from({ length: station.levels.length - start + 1 }, (_, i) => start + i).map((v) => (
                    <option key={v} value={v}>{v} / {station.levels.length}</option>
                  ))}
                </select>
              </li>
              {isOpen && <NextLevel station={station} next={next} />}
            </Fragment>
          )
        })}
      </ul>
    </details>
  )
}
