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
  return (
    <div className="ly-file-access" role="group" aria-label={label}>
      {fileAccessOptions.map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={disabled}
          aria-pressed={option.id === value}
          data-level={option.id}
          title={option.tip}
          aria-description={option.tip}
          onClick={() => pick(option.id)}
        >
          {option.name}
        </button>
      ))}
    </div>
  )
}
