import { useState } from 'react'
import { FilePenLine, Trash2 } from 'lucide-react'
import { removeDraft, resumeDraft, short, useData, useUI, when } from '../core/app'
import { useDraftList, type DraftItem } from '../core/drafts'
import { Confirm, IconButton, Modal } from './primitives'
import { composerNames as modeLabels } from '../core/task-mode'

function ViewDrafts({ close }: { close: () => void }) {
  const items = useDraftList((s) => s.items)
  const threads = useData((s) => s.threads)
  const [deleting, ask] = useState<DraftItem>()
  return (
    <Modal title="草稿箱" hint="未发送的内容只保存在这台设备，切换对话或重启后可继续填写。" close={close}>
      <div className="group-list">
        {items.map((item) => {
          const t = item.thread ? threads.find((t) => t.id === item.thread) : undefined
          const { attachments, mode, draft } = item.value
          const hint = [
            t?.title || '新对话',
            modeLabels[mode],
            attachments.length ? attachments.length + ' 项附件' : '',
            when(item.when),
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <div className="binding-row" key={item.key}>
              <button
                className="choose-binding"
                onClick={() => {
                  close()
                  resumeDraft(item.key)
                }}
              >
                <FilePenLine size={15} />
                <span className="row-data">
                  <strong>{short(draft || attachments[0]?.name || '草稿', 72)}</strong>
                  <small>{hint}</small>
                </span>
              </button>
              <IconButton icon={Trash2} label="删除草稿" size={15} onClick={() => ask(item)} />
            </div>
          )
        })}
      </div>
      {deleting && (
        <Confirm
          title="删除这份未发送的草稿？"
          danger
          action="删除草稿"
          close={() => ask(undefined)}
          confirm={() => {
            removeDraft(deleting.key)
            ask(undefined)
            if (items.length === 1) close()
          }}
        >
          {short(deleting.value.draft || deleting.value.attachments[0]?.name || '当前草稿', 90)}
        </Confirm>
      )}
    </Modal>
  )
}
export function DraftShelf({ small = false }: { small?: boolean }) {
  const [visible, set] = useState(false)
  const page = useUI((s) => s.page)
  const count = useDraftList(
    (s) => s.items.filter((item) => page !== 'home' || item.key !== 'start').length,
  )
  if (!count && !visible) return null
  return (
    <>
      <button
        className={'text-btn subtle' + (small ? ' sm' : '')}
        title="草稿箱"
        aria-label="草稿箱"
        onClick={() => set(true)}
      >
        <FilePenLine size={15} />
        {small ? '草稿' : '草稿箱'} · {count}
      </button>
      {visible && <ViewDrafts close={() => set(false)} />}
    </>
  )
}
