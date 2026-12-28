import { useState } from 'react'

export function Quantity({
  label,
  value,
  min,
  max,
  step = 0.05,
  change,
  disabled = false,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  change: (n: number) => void
  disabled?: boolean
}) {
  const [draft, edit] = useState<string>()
  const clean = (n: number) =>
    Math.min(max, Math.max(min, step === 1 && Number.isInteger(min) ? Math.round(n) : n))
  return (
    <label className="lyg-quantity">
      <span>{label}</span>
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={draft ?? Number(value.toFixed(5))}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const raw = e.currentTarget.value
          edit(raw)
          const n = Number(raw)
          if (raw.trim() && Number.isFinite(n) && n >= min && n <= max) change(clean(n))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const raw = e.currentTarget.value.trim()
          if (raw && Number.isFinite(Number(raw)) && clean(Number(raw)) !== value)
            change(clean(Number(raw)))
          edit(undefined)
        }}
      />
    </label>
  )
}

export function Options<T extends string>({
  name,
  value,
  choices,
  choose,
}: {
  name: string
  value: T
  choices: readonly (readonly [T, string])[]
  choose: (v: T) => void
}) {
  return (
    <div className="lyg-choices" role="group" aria-label={name}>
      {choices.map(([v, label]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => choose(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}
