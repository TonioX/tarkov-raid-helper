import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ItemChoice } from '../components/ItemRef.tsx'
import { MapAccessNote, Padlock } from '../components/MapAccess.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { isMapOpen } from '../domain/availability.ts'
import { chapterState, endingMark, ENDINGS, followMark, nextSteps, stepsOf, ticksOf, ticksUpTo, type ChapterState } from '../domain/story.ts'
import type { Ending, StoryGroup, StoryStep } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useMapHref } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

/** Longer lists ("any dogtag") say nothing the text does not. */
const ITEMS_SHOWN = 3

type Tick = (ids: string[]) => void

function Step({ state, step, next, onTick }: { state: ChapterState; step: StoryStep; next: boolean; onTick: Tick }) {
  const { t } = useI18n()
  const { setStory } = useProgress()
  const { mapBySlug, traderBySlug } = useData()
  const mapHref = useMapHref()
  const done = state.done.has(step.id)
  const upTo = done ? [] : ticksUpTo(state, step)
  const opens = step.opens && [
    ...step.opens.maps.map((slug) => mapBySlug.get(slug)?.name ?? slug),
    ...step.opens.traders.map((slug) => traderBySlug.get(slug)?.name ?? slug),
  ]
  const items = step.items && step.items.length <= ITEMS_SHOWN ? step.items : undefined
  const placed = [...new Set(step.spots?.map((s) => s.map))]
  return (
    <li className={['story-step', step.parent && 'is-detail', done && 'is-done', next && 'is-next'].filter(Boolean).join(' ')}>
      <label className="done-toggle">
        <input type="checkbox" checked={done} disabled={step.auto} aria-label={t.story.markStep(step.text)}
          onChange={() => setStory(ticksOf(state, step), !done)} />
      </label>
      <div>
        <p>
          <span className="story-text" lang={step.foreign && 'en'}>{step.text}</span>{' '}
          {step.optional && <span className="tag">{t.sheet.optional}</span>}{' '}
          {step.auto && <span className="muted">{t.story.auto}</span>}
          {upTo.length > 1 && (
            <button className="text-button story-upto" onClick={() => onTick(upTo)}>{t.story.upTo(upTo.length)}</button>
          )}
        </p>
        {opens && opens.length > 0 && <p className="story-opens">{t.story.opens(opens)}</p>}
        {!done && placed.length > 0 && (
          <p className="map-links">
            {placed.map((m) => (
              <Link key={m} {...mapHref(null, step, m)}>{t.sheet.onMap} {mapBySlug.get(m)?.name}</Link>
            ))}
          </p>
        )}
        {!done && items && <ItemChoice ids={items} />}
        {!done && step.keys?.map((any) => <div key={any.join()} className="story-key"><span className="muted">{t.sheet.keys}</span><ItemChoice ids={any} /></div>)}
      </div>
    </li>
  )
}

function Group({ state, group, next, onTick }: { state: ChapterState; group: StoryGroup; next: Set<string>; onTick: Tick }) {
  const { t } = useI18n()
  const aside = !state.counted.has(group)
  return (
    <section className={aside ? 'story-group is-aside' : 'story-group'}>
      {group.condition && <h3>{group.condition}</h3>}
      {aside && <p className="hint">{t.story.aside}</p>}
      <ul>
        {group.steps.map((s) => <Step key={s.id} state={state} step={s} next={next.has(s.id)} onTick={onTick} />)}
      </ul>
    </section>
  )
}

/** Every map the story or a quest holds back. */
function MapBoard({ state, onTick }: { state: ChapterState; onTick: Tick }) {
  const { t } = useI18n()
  const { maps } = useData()
  const now = useSituation()
  const steps = stepsOf(state.chapter)
  const rank = (id?: string) => steps.findIndex((s) => s.id === id)
  // The night version of a map opens with it.
  const held = maps.filter((m, i) => m.access && !(m.access.step && maps.slice(0, i).some((o) => o.access?.step?.id === m.access!.step!.id)))
  const own = held.filter((m) => rank(m.access!.step?.id) >= 0).sort((a, b) => rank(a.access!.step!.id) - rank(b.access!.step!.id))
  const others = held.filter((m) => !own.includes(m))
  return (
    <section className="map-board">
      <h2>{t.story.maps}</h2>
      <p className="hint">{state.followed ? t.story.mapsHelp : t.story.mapsUnknown}</p>
      <ul>
        {own.map((m) => {
          const step = steps[rank(m.access!.step!.id)]!
          const open = state.followed && isMapOpen(now, m)
          const ids = [...step.before ?? [], step.id].filter((id) => !state.done.has(id))
          return (
            <li key={m.slug} className={open ? 'is-open' : undefined}>
              <b>{m.name}{state.followed && !open && <> <Padlock /></>}</b>
              {open ? <span className="map-state">{t.access.open}</span> : <>
                <span className="muted">{step.text}</span>
                <button className="button" aria-label={t.story.haveMap(m.name)} onClick={() => onTick(ids)}>{t.story.have}</button>
              </>}
            </li>
          )
        })}
      </ul>
      {others.map((m) => <MapAccessNote key={m.slug} map={m} named />)}
    </section>
  )
}

export default function StoryView() {
  const { t, lang } = useI18n()
  const { story: chapters } = useData()
  const { story: marks, setStory } = useProgress()
  const [ticked, setTicked] = useState<string[]>([])
  const asked = useParams().chapitre
  const states = chapters.map((c) => chapterState(c, marks))
  const state = asked ? states.find((s) => s.chapter.slug === asked) : states.find((s) => s.followed && !s.finished) ?? states[0]
  if (!state) return <div className="notice"><h1>{t.story.unknown}</h1><p><Link to="/histoire">{t.story.title}</Link></p></div>

  const { chapter } = state
  const all = stepsOf(chapter)
  const endings = ENDINGS.filter((e) => chapter.groups.some((g) => g.endings?.includes(e)))
  const next = new Set(nextSteps(state).filter((s) => !s.optional).slice(0, 1).map((s) => s.id))
  const onTick: Tick = (ids) => { setStory(ids, true); setTicked(ids) }
  const shown = chapter.groups.filter((g) => !state.discarded.has(g))
  const aim = (e: Ending | 'all') => {
    setStory(ENDINGS.map(endingMark), false)
    if (e !== 'all') setStory([endingMark(e)], true)
  }

  return (
    <div className="with-rail">
      <nav className="rail" aria-label={t.story.chapters}>
        {states.map((s) => (
          <Link key={s.chapter.slug} to={`/histoire/${s.chapter.slug}`} onClick={() => setTicked([])}
            aria-current={s === state ? 'page' : undefined}>
            <span className="rail-name">{s.chapter.name}</span>
            <span className="rail-count">{s.finished ? '✓' : s.followed ? `${s.completed}/${s.total}` : ''}</span>
          </Link>
        ))}
      </nav>
      <div className="content story">
        <header>
          <h1>{chapter.name}</h1>
          {lang !== 'en' && chapter.altName !== chapter.name && <p className="name-en" lang="en">{chapter.altName}</p>}
          <p className="story-meter">
            <progress max={state.total} value={state.followed ? state.completed : 0} aria-label={t.filters.progress} />
            <span>{state.finished ? t.story.finished : state.followed ? t.story.progress(state.completed, state.total) : t.story.notFollowed}</span>
            <a href={chapter.wiki} target="_blank" rel="noreferrer">{t.sheet.wiki}</a>
          </p>
        </header>

        {!state.finished && (
          <section className="story-start">
            {!all.some((s) => marks[s.id]) && <>
              <h2>{t.story.start}</h2>
              {chapter.after.map((slug) => chapters.find((c) => c.slug === slug)).map((c) => c && (
                <p key={c.slug}>{t.story.after} <Link to={`/histoire/${c.slug}`}>{c.name}</Link></p>
              ))}
              {chapter.start.slice(0, 1).map((line) => <p key={line}>{line}</p>)}
              {chapter.start.length > 1 && <ul>{chapter.start.slice(1).map((line) => <li key={line}>{line}</li>)}</ul>}
              <button className={state.followed ? 'button' : 'button is-primary'} onClick={() => setStory([followMark(chapter)], !state.followed)}>
                {state.followed ? t.story.unfollow : t.story.follow}
              </button>
            </>}
            <p className="hint">{t.story.followHelp}</p>
          </section>
        )}

        {ticked.length > 0 && (
          <p className="story-undo" role="status">
            {t.story.ticked(ticked.length)}{' '}
            <button className="button" onClick={() => { setStory(ticked, false); setTicked([]) }}>{t.backup.cancel}</button>
          </p>
        )}

        {all.some((s) => s.opens) && <MapBoard state={state} onTick={onTick} />}

        {endings.length > 0 && (
          <div className="story-aim">
            <Segmented<Ending | 'all'> label={t.story.aim} showLabel value={state.ending ?? 'all'} onChange={aim}
              options={[['all', t.story.noAim], ...endings.map((e) => [e, t.story.endings[e]] as const)]} />
            {state.discarded.size > 0 && <p className="hint">{t.story.discarded(state.discarded.size)}</p>}
          </div>
        )}

        {shown.map((g, i) => (
          <div key={g.steps[0]!.id} className="story-part">
            {g.title && g.title !== shown[i - 1]?.title && (
              <h2>{g.title}{g.endings && <span>{t.story.leadsTo(g.endings.map((e) => t.story.endings[e]))}</span>}</h2>
            )}
            <Group state={state} group={g} next={next} onTick={onTick} />
          </div>
        ))}
      </div>
    </div>
  )
}
