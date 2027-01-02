import { Link } from 'react-router'
import { statusOf } from '../domain/filter.ts'
import { isMapOpen } from '../domain/availability.ts'
import type { Objective, Quest } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useQuestHref } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

export function QuestLink({ quest }: { quest: Quest }) {
  const href = useQuestHref()
  const status = statusOf(useProgress().progress, quest)
  return (
    <Link to={href(quest.slug)} preventScrollReset className={`quest-link is-${status}`}>{quest.name}</Link>
  )
}

export function DoneToggle({ quest }: { quest: Quest }) {
  const { t } = useI18n()
  const { progress, setStatus } = useProgress()
  const done = statusOf(progress, quest) === 'done'
  return (
    <label className="done-toggle">
      <input
        type="checkbox"
        checked={done}
        onChange={() => setStatus([quest.id], done ? 'todo' : 'done')}
        aria-label={t.markDone(quest.name)}
      />
    </label>
  )
}

export function MapNames({ slugs }: { slugs: string[] }) {
  const { mapBySlug } = useData()
  const { t } = useI18n()
  if (!slugs.length) return <span className="muted">{t.noMap}</span>
  return <>{slugs.map((s) => mapBySlug.get(s)?.name ?? s).join(', ')}</>
}

/** The English name helps French players with the wiki. Not the other way round. */
export function EnglishName({ quest }: { quest: Quest }) {
  const { lang } = useI18n()
  if (lang === 'en' || quest.altName === quest.name) return null
  return <span className="name-en" lang="en">{quest.altName}</span>
}

/** Every map of the quest is still out of the location screen. */
function useOutOfReach(quest: Quest): boolean {
  const { mapBySlug } = useData()
  const now = useSituation()
  return quest.maps.length > 0 && statusOf(now.progress, quest) !== 'done' && quest.maps.every((slug) => {
    const map = mapBySlug.get(slug)
    return map && !isMapOpen(now, map)
  })
}

export function QuestTags({ quest }: { quest: Quest }) {
  const { t } = useI18n()
  const outOfReach = useOutOfReach(quest)
  const status = statusOf(useProgress().progress, quest)
  return (
    <>
      {status === 'active' && <span className="tag tag-active">{t.inProgress}</span>}
      {quest.faction !== 'Any' && <span className="tag">{quest.faction}</span>}
      {outOfReach && <span className="tag">{t.access.closed}</span>}
      {quest.kappa && <span className="tag">Kappa</span>}
    </>
  )
}

/** Story steps already give the amount in their text. */
export function ObjectiveCount({ objective: o }: { objective: Objective }) {
  const { t } = useI18n()
  return o.count && o.count > 1 ? <b className="count">×{t.number(o.count)}</b> : null
}
