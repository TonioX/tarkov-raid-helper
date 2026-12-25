import { useState } from 'react'

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
}

/** Keeps what is being typed ("", "-", "1.") and only reports valid numbers. */
export function NumberField({ label, value, min, max, step = 1, onChange }: NumberFieldProps) {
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
