import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import { skins, type Skin } from './skins'

function ColorField({
  label,
  value,
  apply,
}: {
  label: string
  value: string
  apply: (hex: string) => void
}) {
  const [draft, edit] = useState<string>()
  return (
    <div className="lyg-skin-color">
      <span>{label}</span>
      <label style={{ backgroundColor: value }}>
        <input aria-label={label} type="color" value={value} onChange={(e) => apply(e.target.value)} />
      </label>
      <input
        aria-label={label + '色值'}
        spellCheck={false}
        maxLength={7}
        value={draft ?? value.toUpperCase()}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const hex = e.currentTarget.value.trim().replace(/^#/, '')
          if (/^[0-9a-f]{6}$/i.test(hex)) apply('#' + hex.toLowerCase())
          edit(undefined)
        }}
      />
    </div>
  )
}

export function SkinPicker({
  options,
  change,
  current,
  preview,
  included,
  include,
  onlyColor,
}: {
  options: Skin[]
  change: (items: Skin[]) => void
  current: Skin
  preview: (s: Skin) => void
  included: string[]
  include: (ids: string[]) => void
  onlyColor: string
}) {
  const reset = skins.find((s) => s.id === current.id)
  function adjust(next: Skin) {
    change(options.map((s) => (s.id === next.id ? next : s)))
    preview(next)
  }
  return (
    <>
      <div className="lyg-skins">
        {options.map((item) => (
          <div key={item.id}>
            <button type="button" onClick={() => preview(item)} aria-pressed={current.id === item.id}>
              <i style={{ background: item.base }} />
              {!onlyColor && <i style={{ background: item.accent }} />}
              {item.name}
            </button>
            <input
              type="checkbox"
              aria-label={'导出' + item.name}
              checked={included.includes(item.id)}
              onChange={(e) =>
                include(e.target.checked ? [...included, item.id] : included.filter((id) => id !== item.id))
              }
            />
          </div>
        ))}
      </div>
      <div className="lyg-paint-edit" key={current.id}>
        <ColorField label="基色" value={current.base} apply={(base) => adjust({ ...current, base })} />
        {!onlyColor && (
          <ColorField
            label="光色"
            value={current.accent}
            apply={(accent) => adjust({ ...current, accent })}
          />
        )}
        {reset && (
          <IconButton icon={RotateCcw} size={14} label="还原当前配色" onClick={() => adjust(reset)} />
        )}
      </div>
    </>
  )
}
