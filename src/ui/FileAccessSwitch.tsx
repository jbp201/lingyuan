import { useId } from 'react'
import { Check } from 'lucide-react'
import type { FileAccess } from '../core/types'
import { fileAccessOptions } from '../core/file-access'
import './file-access.css'

type Props = {
  value: FileAccess
  pick: (choice: FileAccess) => void
  label?: string
  disabled?: boolean
}
export default function FileAccessSwitch({ value, pick, label = '项目文件权限', disabled = false }: Props) {
  const name = useId()
  return (
    <div className="ly-file-access" role="radiogroup" aria-label={label}>
      {fileAccessOptions.map((option) => (
        <label key={option.id} title={option.tip} data-level={option.id}>
          <input
            type="radio"
            name={name}
            aria-label={option.name}
            aria-description={option.tip}
            value={option.id}
            disabled={disabled}
            checked={option.id === value}
            onChange={() => pick(option.id)}
          />
          <span>
            {value === option.id && <Check size={12} aria-hidden="true" strokeWidth={2.5} />}
            {option.name}
          </span>
        </label>
      ))}
    </div>
  )
}
