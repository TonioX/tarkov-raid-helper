import { useRef, useState } from 'react'
import { countProgress, fromFile, toFile, type Backup, type Import, type ImportError } from '../domain/save.ts'
import { countLevels } from '../domain/hideout.ts'
import { countStory } from '../domain/story.ts'
import { useI18n } from '../i18n/index.tsx'
import { useData } from '../state/data.tsx'
import { useProgress } from '../state/progress.tsx'

type Outcome = { kind: 'error'; error: ImportError } | { kind: 'done' } | null

export function BackupDialog() {
  const { t } = useI18n()
  const b = t.backup
  const { quests, hideout: stations, story: chapters } = useData()
  const { progress, faction, profile, availableOnly, hideout, stock, story, restore } = useProgress()
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<Import | null>(null)
  const [outcome, setOutcome] = useState<Outcome>(null)

  const summary = (s: Backup) => {
    const { done, active } = countProgress(s.progress)
    return b.summary(done, active, s.profile.level, s.faction === 'all' ? null : s.faction,
      s.hideout ? countLevels(stations, s.hideout).built : null,
      s.stock ? Object.keys(s.stock).length : null,
      s.story ? countStory(chapters, s.story) : null)
  }

  const save = () => {
    const now = new Date()
    const url = URL.createObjectURL(new Blob(
      [toFile({ progress, faction, profile, availableOnly, hideout, stock, story }, now)], { type: 'application/json' },
    ))
    const link = document.createElement('a')
    link.href = url
    link.download = `tarkov-raid-helper-${now.toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const read = async (file: File) => {
    setPending(null)
    setOutcome(null)
    let text: string
    try {
      text = await file.text()
    } catch {
      text = ''
    }
    const result = fromFile(text, new Set(quests.map((q) => q.id)))
    if (typeof result === 'string') setOutcome({ kind: 'error', error: result })
    else setPending(result)
  }

  return (
    <>
      <button className="button" onClick={() => {
        setPending(null)
        setOutcome(null)
        dialog.current?.showModal()
      }}>{b.open}</button>
      <dialog ref={dialog} className="backup" aria-labelledby="backup-title">
        <h2 id="backup-title">{b.title}</h2>
        <p>{b.current} {summary({ progress, faction, profile, hideout, stock, story })}</p>

        {pending ? (
          <div className="backup-confirm" role="alert">
            <p>
              {b.inFile(pending.exportedAt?.toLocaleDateString(t.locale, { dateStyle: 'long' }) ?? null)}{' '}
              {summary(pending.saved)}
            </p>
            {pending.unknown > 0 && <p className="hint">{b.unknown(pending.unknown)}</p>}
            <p className="warning">{b.replaceWarning}{pending.saved.hideout ? '' : ` ${b.keepsHideout}`}{pending.saved.stock ? '' : ` ${b.keepsStock}`}{pending.saved.story ? '' : ` ${b.keepsStory}`}</p>
            <div className="backup-actions">
              <button className="button" onClick={() => setPending(null)}>{b.cancel}</button>
              <button className="button is-primary" onClick={() => {
                restore(pending.saved)
                setPending(null)
                setOutcome({ kind: 'done' })
              }}>{b.replace}</button>
            </div>
          </div>
        ) : (
          <>
            {outcome && (
              <p role="status" className={outcome.kind === 'error' ? 'warning' : 'backup-done'}>
                {outcome.kind === 'error' ? b.errors[outcome.error] : b.imported}
              </p>
            )}
            <p className="hint">{b.help}</p>
            <div className="backup-actions">
              <button className="button is-primary" onClick={save}>{b.export}</button>
              <label className="button">
                {b.import}
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = '' // Lets the same file be chosen again.
                    if (file) void read(file)
                  }}
                />
              </label>
              <button className="button" onClick={() => dialog.current?.close()}>{t.sheet.close}</button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
