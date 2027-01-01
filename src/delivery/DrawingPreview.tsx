import { useState } from 'react'
import { VectorThumbnail } from './VectorThumbnail'
import { ArrowRight, Layers, PenLine } from 'lucide-react'
import { openThread, saveAside, scope, show, threadById, toast, ui } from '../core/app'
import { useProjectChat } from '../core/project-chat'
import { priorRequest } from '../core/recovery'
import { busy } from '../core/runner'
import type { ChatEntry, Thread } from '../core/types'
import { Modal } from '../ui/primitives'
import { FileActions } from './FileActions'
import { downloadable } from './FileSetCard'
import OutputPreview from './OutputPreview'
import type { DrawingDraft } from './drawing'
import './drawing.css'

type Props = { entry: ChatEntry; thread: Thread; draft: DrawingDraft }

export default function DrawingPreview({ thread, entry, draft }: Props) {
  const [open, preview] = useState(false)
  const [owner] = useState(scope)
  const working = entry.state === 'running' || entry.state === 'review'
  const [file] = draft.set.files
  if (!file || thread.origin) return null
  const resume = () => {
    const active = threadById(thread.id)
    const inEditor = ui().page === 'code' && useProjectChat.getState().session?.active === thread.id
    if (
      scope() !== owner ||
      (!inEditor && (ui().page !== 'thread' || ui().thread !== thread.id)) ||
      !active ||
      active.origin ||
      busy(active) ||
      active.workspace?.id !== thread.workspace?.id ||
      active.entries.find((v) => v.id === entry.id)?.drawing?.set.id !== draft.set.id
    )
      return toast('当前任务或项目有变化，请回到原对话核对草稿。', 'alert')
    const first = priorRequest(active, entry)
    if (!first || first.windowTask || first.origin || first.sentBy) return
    if (inEditor) openThread(thread.id, entry.id)
    if (ui().thread !== thread.id || ui().page !== 'thread') return
    if ((ui().draft || ui().attachments.length) && !saveAside(thread.id))
      return toast('请先收好输入框中的草稿。', 'alert')
    show({
      mode: 'auto',
      web: 'off',
      draft: '继续绘制这份 SVG 动画，沿用已有画面。原要求如下。\n' + first.text.slice(0, 1200),
      attachments: [
        {
          id: 'ly-drawing-' + draft.set.id,
          kind: 'file',
          name: file.path,
          text: file.text,
          size: new TextEncoder().encode(file.text).length,
          reuse: false,
        },
      ],
    })
    preview(false)
    toast('草图已加入输入框，发送后继续。')
  }
  return (
    <section className="ly-drawing" aria-label="动画草稿">
      <button className="ly-drawing-show" onClick={() => preview(true)}>
        <VectorThumbnail source={file.text} />
        <span>
          <b>{draft.set.title}</b>
          <small>
            <Layers size={14} />
            {working ? '绘制中' : '已保留草稿'} · {draft.layers.length} 层
          </small>
        </span>
        <ArrowRight size={16} />
      </button>
      {!working && !busy(thread) && (
        <button type="button" className="text-btn ly-drawing-resume" onClick={resume}>
          <PenLine size={15} />
          继续绘制
        </button>
      )}
      {open && (
        <Modal
          wide
          extra="ly-files-modal"
          title={draft.set.title}
          hint={'本机草稿 · ' + draft.layers.length + ' 层'}
          close={() => preview(false)}
          foot={
            <>
              <FileActions
                format="SVG"
                file={async () => downloadable(file)}
                thread={thread}
                allowFolder={false}
              />
              <button className="btn" onClick={() => preview(false)}>
                关闭预览
              </button>
            </>
          }
        >
          <OutputPreview key={draft.set.id} file={file} all={draft.set.files} />
        </Modal>
      )}
    </section>
  )
}
