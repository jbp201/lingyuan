import { useEffect, useState } from 'react'
import { FilePenLine, Trash2 } from 'lucide-react'
import { removeDraft, resumeDraft, short, useData, useStoreStatus, useUI, when } from '../core/app'
import { useDraftList, type DraftItem } from '../core/drafts'
import { Confirm, IconButton, Modal } from './primitives'
import { composerNames as modeLabels } from '../core/task-mode'
import { isAndroid } from '../platform'

function ViewDrafts({ close }: { close: () => void }) {
  const items = useDraftList((s) => s.items)
  const threads = useData((s) => s.threads)
  const [deleting, ask] = useState<DraftItem>()
  const home = useUI((s) => isAndroid && s.page === 'home')
  const [owner] = useState(useStoreStatus.getState)
  const current = (item: DraftItem) =>
    !isAndroid ||
    (owner.ready && owner === useStoreStatus.getState() && useDraftList.getState().items.includes(item))
  useEffect(() => {
    if (!isAndroid) return
    window.addEventListener('lingyuan:scope-leave', close)
    window.addEventListener('lingyuan:sign-out', close)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', close)
      window.removeEventListener('lingyuan:sign-out', close)
    }
  }, [close])
  return (
    <Modal
      title="草稿箱"
      hint={
        isAndroid
          ? '仅保存在本机，点草稿继续编辑。'
          : '草稿仅保存在本机。切换对话或重启后可继续编辑。'
      }
      extra={isAndroid ? 'ly-phone-drafts' : ''}
      close={close}
    >
      <div className="group-list">
        {items.map((item) => {
          const t = item.thread ? threads.find((t) => t.id === item.thread) : undefined
          const { attachments, mode, draft } = item.value
          const editing = home && item.key === 'start'
          const hint = [
            editing ? '正在编辑' : t?.title || '新对话',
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
                aria-current={editing || undefined}
                onClick={() => {
                  if (!current(item)) return
                  close()
                  if (editing) {
                    requestAnimationFrame(() => {
                      if (current(item) && !document.hidden && !document.querySelector('dialog[open]'))
                        document
                          .querySelector<HTMLTextAreaElement>('.ly-phone-dock [data-composer]')
                          ?.focus()
                    })
                    return
                  }
                  resumeDraft(item.key)
                }}
              >
                <FilePenLine size={15} />
                <span className="row-data">
                  <strong>{short(draft || attachments[0]?.name || '草稿', 72)}</strong>
                  <small>{hint}</small>
                </span>
              </button>
              <IconButton
                icon={Trash2}
                label={editing ? '删除当前草稿' : '删除草稿'}
                size={isAndroid ? 17 : 15}
                onClick={() => ask(item)}
              />
            </div>
          )
        })}
      </div>
      {deleting && (
        <Confirm
          title={home && deleting.key === 'start' ? '清空正在编辑的草稿？' : '删除这份未发送的草稿？'}
          danger
          action="删除草稿"
          close={() => ask(undefined)}
          confirm={() => {
            if (!current(deleting)) return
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
  const count = useDraftList((s) =>
    isAndroid ? s.items.length : s.items.filter((item) => page !== 'home' || item.key !== 'start').length,
  )
  if (!count && !visible) return null
  return (
    <>
      <button
        className={'text-btn subtle' + (small ? ' sm' : '') + (isAndroid ? ' ly-phone-draft-trigger' : '')}
        title="草稿箱"
        aria-label="草稿箱"
        aria-description={isAndroid ? count + ' 份未发草稿' : undefined}
        onClick={() => set(true)}
      >
        <FilePenLine size={15} />
        {small ? '草稿' : '草稿箱'} · {count}
      </button>
      {visible && <ViewDrafts close={() => set(false)} />}
    </>
  )
}
