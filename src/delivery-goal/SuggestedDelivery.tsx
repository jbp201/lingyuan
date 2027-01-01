import { useMemo } from 'react'
import { ChevronRight, ListChecks } from 'lucide-react'
import { namesOf } from './office'
import { suggestOfficeGoals } from './suggest'

export function SuggestedDelivery({ text, open }: { text: string; open: () => void }) {
  const selected = useMemo(() => (text.trimStart().startsWith('/') ? [] : suggestOfficeGoals(text)), [text])
  if (selected.length < 2) return null
  const names = namesOf(selected)
  return (
    <button
      type="button"
      className="ly-deliver-mode ly-bundle-hint"
      onClick={open}
      aria-haspopup="dialog"
      aria-label={'核对交付清单，' + names}
      title="分别创建文件并核对进度。直接发送则按普通任务处理。"
    >
      <ListChecks size={16} />
      <span>{names}</span>
      <strong>按清单交付</strong>
      <ChevronRight size={14} />
    </button>
  )
}
