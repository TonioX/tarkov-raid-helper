import { Link } from 'react-router'
import { isMapOpen } from '../domain/availability.ts'
import { stepsOf } from '../domain/story.ts'
import type { GameMap, QuestRef } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { QuestLink } from './QuestBits.tsx'

export function Padlock() {
  const { t } = useI18n()
  return (
    <svg className="padlock" viewBox="0 0 12 14" width="11" height="13" role="img" aria-label={t.access.closed}>
      <path d="M3 6V4a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="1" y="6" width="10" height="7" fill="currentColor" />
    </svg>
  )
}

/** Name of a map in a list, with a padlock while it is closed. */
export function RailMap({ map }: { map: { slug: string; name: string } | GameMap }) {
  const now = useSituation()
  const closed = 'access' in map && !isMapOpen(now, map)
  return <span className="rail-name">{map.name}{closed && <> <Padlock /></>}</span>
}

function QuestName({ quest }: { quest: QuestRef }) {
  const { graph } = useData()
  const known = quest.slug ? graph.bySlug.get(quest.slug) : undefined
  return known ? <QuestLink quest={known} /> : <b>{quest.name}</b>
}

/** How to get to a map that is closed, or never in the location screen. Nothing when it is simply open. */
export function MapAccessNote({ map, named }: { map: GameMap; named?: boolean }) {
  const { t } = useI18n()
  const { story, mapBySlug } = useData()
  const now = useSituation()
  const { access } = map
  if (!access) return null
  const closed = !isMapOpen(now, map)
  const unknownQuest = access.quest && !access.quest.slug
  if (!closed && !access.transitOnly && !unknownQuest) return null
  const from = access.from.flatMap((slug) => mapBySlug.get(slug)?.name ?? [])
  const chapter = (slug: string) => story.find((c) => c.slug === slug)
  const opener = access.step && chapter(access.step.chapter)
  const step = opener && stepsOf(opener).find((s) => s.id === access.step!.id)
  const gate = access.transitChapter && chapter(access.transitChapter)
  return (
    <p className={closed ? 'map-access is-closed' : 'map-access'}>
      {closed && <Padlock />}
      <span>
        {named && <b>{map.name}. </b>}
        {access.transitOnly && t.access.transitOnly(from)}
        {opener && step && <>{t.access.byStep} <Link to={`/histoire/${opener.slug}`}>{opener.name}</Link>{t.colon}{step.text}. </>}
        {access.quest && <>{t.access.byQuest} <QuestName quest={access.quest} />{unknownQuest && ` ${t.access.untracked}`}. </>}
        {!access.transitOnly && from.length > 0 && <>
          {t.access.meanwhile(from)}
          {access.transitQuest && <> {t.access.afterQuest} <QuestName quest={access.transitQuest} /></>}
          {gate && <> {t.access.afterChapter} <Link to={`/histoire/${gate.slug}`}>{gate.name}</Link></>}.
        </>}
      </span>
    </p>
  )
}
