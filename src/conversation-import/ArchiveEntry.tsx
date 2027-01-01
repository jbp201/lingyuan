import { useState } from 'react'
import { ChevronDown, Copy } from 'lucide-react'
import { toast, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import type { ChatEntry } from '../core/types'
import { IconButton } from '../ui/primitives'
import { sourceName } from './model'
import './entry.css'

// The archive is a transcript. It never mounts live previews, approval
// buttons, re-run actions, Markdown embeds or links to local project files.
export function ArchiveEntry({ message, text }: { message: ChatEntry; text: string }) {
  const [full, set] = useState(false)
  const user = message.role === 'user'
  const label = sourceName(message.importedFrom!)
  const long = text.length > 3200
  const body = full || !long ? text : text.slice(0, 3200).replace(/[\ud800-\udbff]$/u, '') + '…'
  return (
    <section className="ly-imported-turn" data-ly-turn-id={message.id} data-user={user}>
      <header>
        <strong>{user ? '我' : label}</strong>
        <span>{user ? label + ' · ' : ''}导入记录</span>
        <time dateTime={new Date(message.at).toISOString()}>
          {new Date(message.at).toLocaleDateString('zh-CN')}
        </time>
        <IconButton
          icon={Copy}
          size={15}
          label="复制导入的文字"
          onClick={() =>
            void copyText(text)
              .then(() => toast('已复制文字'))
              .catch(warn)
          }
        />
      </header>
      <div dir="auto">{body}</div>
      {long && (
        <button type="button" className="text-btn" aria-expanded={full} onClick={() => set(!full)}>
          <ChevronDown size={15} />
          {full ? '收起长消息' : '展开全文'}
        </button>
      )}
    </section>
  )
}
