import { useMemo, useState } from 'react'
import { BackupDialog } from './BackupDialog.tsx'
import { isAvailable, MAX_LEVEL } from '../domain/availability.ts'
import { forFaction, statusOf } from '../domain/filter.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useProgress } from '../state/progress.tsx'

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
}

/** Keeps what is being typed ("", "-", "1.") and only reports valid numbers. */
function NumberField({ label, value, min, max, step = 1, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="number"
      inputMode={min < 0 ? 'text' : 'numeric'}
      aria-label={label}
      title={label}
      min={min}
      max={max}
      step={step}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value)
        const typed = e.target.valueAsNumber
        if (!Number.isNaN(typed) && typed >= min && typed <= max) onChange(step === 1 ? Math.round(typed) : typed)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

export function ProfileBar() {
  const { quests, traders } = useData()
  const { profile, setProfile, availableOnly, setAvailableOnly, progress, faction } = useProgress()
  const { t } = useI18n()
  const now = useSituation()

  // Only what some quest actually asks for: most small traders have nothing to set.
  const fields = useMemo(() => {
    const reqs = quests.flatMap((q) => q.traderReqs)
    return traders.map((trader) => ({
      trader,
      level: reqs.some((r) => r.trader === trader.slug && r.kind === 'level' && r.value > 1),
      reputation: reqs.some((r) => r.trader === trader.slug && r.kind === 'reputation'),
    })).filter((f) => f.level || f.reputation)
  }, [quests, traders])

  const count = useMemo(
    () => forFaction(quests, faction).filter((q) => statusOf(progress, q) !== 'done'
      && (statusOf(progress, q) === 'active' || isAvailable(now, q))).length,
    [quests, faction, progress, now],
  )

  return (
    <section className="profile" aria-label={t.profile.label}>
      <label className="profile-toggle">
        <input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} />
        <span>{t.profile.availableOnly} <b>{t.number(count)}</b></span>
      </label>
      <label className="profile-level">
        <span>{t.profile.level}</span>
        <NumberField label={t.profile.level} value={profile.level} min={1} max={MAX_LEVEL}
          onChange={(level) => setProfile({ level })} />
      </label>
      <BackupDialog />
      <ul>
        {fields.map(({ trader, level, reputation }) => (
          <li key={trader.slug}>
            <img src={trader.image} alt="" title={trader.name} width={32} height={32} />
            {level && (
              <select
                aria-label={t.profile.traderLevel(trader.name)}
                title={t.profile.traderLevel(trader.name)}
                value={profile.loyalty[trader.slug] ?? 1}
                onChange={(e) => setProfile({ loyalty: { ...profile.loyalty, [trader.slug]: Number(e.target.value) } })}
              >
                {[1, 2, 3, 4].map((v) => <option key={v} value={v}>{t.loyalty(v)}</option>)}
              </select>
            )}
            {reputation && (
              <NumberField label={t.profile.reputation(trader.name)} value={profile.reputation[trader.slug] ?? 0}
                min={-10} max={15} step={0.01}
                onChange={(v) => setProfile({ reputation: { ...profile.reputation, [trader.slug]: v } })} />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
