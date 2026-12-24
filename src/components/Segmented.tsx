import { useId } from 'react'

interface Props<T extends string> {
  label: string
  options: ReadonlyArray<readonly [T, string]>
  value: T
  onChange: (value: T) => void
  showLabel?: boolean
}

export function Segmented<T extends string>({ label, options, value, onChange, showLabel }: Props<T>) {
  const name = useId()
  return (
    <fieldset className="segmented">
      <legend className={showLabel ? undefined : 'sr-only'}>{label}</legend>
      <div>
        {options.map(([key, text]) => (
          <label key={key}>
            <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
