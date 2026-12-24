import { Link } from 'react-router'
import type { RaidPlan } from '../domain/raid.ts'
import type { Parcel } from '../domain/luggage.ts'
import type { Requirement } from '../domain/roll.ts'
import type { GameMap } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useData } from '../state/data.tsx'
import { QuestLink } from './QuestBits.tsx'

interface Props {
  map: GameMap
  /** Selected quests, as in the address of the raid page. */
  selection: string
  plan: RaidPlan
  requirements: Requirement[]
  /** Quest items to carry. */
  parcels: Parcel[]
  /** Those that found no room in the drawn kit; null before the first roll. */
  left: Parcel[] | null
  /** Whether the drawn kit covers a requirement; null before the first roll. */
  met: ((r: Requirement) => boolean) | null
  onLeave: () => void
}

/** What the quests of the planned raid ask from the roulette. */
export function RaidBrief({ map, selection, plan, requirements, parcels, left, met, onLeave }: Props) {
  const { t } = useI18n()
  const { items } = useData()
  const raid = new URLSearchParams(selection ? { quetes: selection } : {})
  return (
    <section className="raid-brief" aria-label={t.roll.forRaid(map.name)}>
      <p className="brief-title">
        <b>{t.roll.forRaid(map.name)}</b>
        {plan.hours && <span>{t.condition.hours(...plan.hours)}</span>}
        <Link to={{ pathname: `/raid/${map.slug}`, search: raid.toString() }}>{t.roll.backToRaid}</Link>
        <button className="text-button" onClick={onLeave}>{t.roll.leaveRaid}</button>
      </p>
      {requirements.length === 0 && plan.barred.length === 0 && parcels.length === 0 && <p className="muted">{t.roll.noRule}</p>}
      <ul>
        {requirements.map((r) => {
          const covered = met?.(r)
          const mark = covered === undefined ? '·' : covered ? '✓' : '✗'
          return (
            <li key={r.slot + r.ids[0]} className={covered === false ? 'is-missing' : covered ? 'is-met' : undefined}>
              <span aria-hidden="true">{mark}</span>
              <span>
                {t.raid.slots[r.slot]} : {r.ids.slice(0, 3).map((id) => items[id]?.short ?? id).join(', ')}
                {r.ids.length > 3 && ` ${t.roll.orMore(r.ids.length - 3)}`}
                {r.mods.length > 0 && `, ${t.raid.with} ${r.mods[0]!.map((id) => items[id]?.short).join(' + ')}`}
                {' '}<span className="muted">
                  ({[...new Set(r.uses.map((u) => u.quest))].map((q, i) => <span key={q.id}>{i > 0 && ', '}<QuestLink quest={q} /></span>)})
                </span>
                {covered === false && <> {r.slot === 'melee' ? t.roll.pickKnife : t.roll.findIt}</>}
              </span>
            </li>
          )
        })}
        {plan.barred.map((slot) => (
          <li key={slot} className="is-met"><span aria-hidden="true">–</span><span>{t.raid.slots[slot]} : {t.raid.barred.toLowerCase()}</span></li>
        ))}
        {parcels.length > 0 && (
          <li className={left?.length ? 'is-missing' : left ? 'is-met' : undefined}>
            <span aria-hidden="true">{left?.length ? '✗' : left ? '✓' : '·'}</span>
            <span>
              {t.roll.luggage(parcels.length)}
              {!!left?.length && ` ${t.roll.noRoom([...new Set(left.map((p) => p.short))].join(', '))}`}
              {parcels.some((p) => p.others > 0) && <span className="muted"> {t.roll.alternatives}</span>}
            </span>
          </li>
        )}
        {plan.conflicts.map((c) => (
          <li key={c.objective.id + c.kind} className="is-missing">
            <span aria-hidden="true">✗</span><span><QuestLink quest={c.quest} /> : {t.raid.conflict[c.kind]}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
