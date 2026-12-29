import { useMemo, useState } from 'react'
import { Copy, FileText, MessageCircle } from 'lucide-react'
import { newChat, openStudio, toast, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import { Field, Modal, Toggle } from '../ui/primitives'
import { snapshotText } from '../materials/text'
import { projectBrief, type Space, type Shelf } from './model'

type Props = { space: Space; shelf: Shelf; now: number; today: string; close: () => void }
export default function Report({ space, shelf, now, today, close }: Props) {
  const [days, period] = useState(7)
  const [works, include] = useState(true)
  const [goal, aim] = useState(true)
  const [custom, edit] = useState<string>()
  const generated = useMemo(
    () => projectBrief(space, shelf, now, today, days, works, goal),
    [space, shelf, now, today, days, works, goal],
  )
  const content = custom ?? generated
  const changed = custom !== undefined && custom !== generated
  const title = space.project.title + ' · ' + today + ' 进度简报'
  const request = () => {
    const file = snapshotText({
      id: '',
      kind: 'file',
      name: title + '.md',
      size: content.length,
      text: content,
    })
    newChat(
      '请把这份项目进度简报改写成可直接汇报的版本。保留时间与数字，区分成果、待办和需要确认的事项。',
      { project: space.project.id, skillId: 'office-clerk', attachments: [file] },
    )
  }
  return (
    <Modal
      title="生成进度简报"
      hint="按本机记录整理。期间筛选只影响已完成日程和近期资料，其余部分展示当前状态。"
      close={close}
      wide
      extra="ly-project-modal"
      foot={
        <div className="row wrap">
          <button
            className="btn"
            disabled={!content.trim()}
            onClick={() =>
              void copyText(content)
                .then(() => toast('简报已复制。'))
                .catch(warn)
            }
          >
            <Copy size={15} />
            复制
          </button>
          <button className="btn" disabled={!content.trim()} onClick={request}>
            <MessageCircle size={15} />
            请灵元润色
          </button>
          <button
            className="btn primary"
            disabled={!content.trim()}
            onClick={() => openStudio({ kind: 'document', title, text: content })}
          >
            <FileText size={15} />
            生成文稿
          </button>
        </div>
      }
    >
      <div className="ly-project-bar">
        <div className="ly-project-filter" role="group" aria-label="简报周期">
          {[7, 30, 0].map((value) => (
            <button
              key={value}
              disabled={changed}
              aria-pressed={days === value}
              onClick={() => {
                period(value)
                edit(undefined)
              }}
            >
              {value ? '近 ' + value + ' 天' : '全部'}
            </button>
          ))}
        </div>
        <div className="row wrap">
          <span>目标</span>
          <Toggle
            label="包含目标"
            disabled={changed}
            value={goal}
            onChange={(v) => {
              aim(v)
              edit(undefined)
            }}
          />
          <span>资料名</span>
          <Toggle
            label="包含资料名"
            disabled={changed}
            value={works}
            onChange={(v) => {
              include(v)
              edit(undefined)
            }}
          />
        </div>
      </div>
      <Field label="内容预览" hint="不含原始附件和对话正文。请灵元润色会打开草稿，确认发送后才调用模型。">
        <textarea rows={14} value={content} onChange={(e) => edit(e.target.value)} spellCheck={false} />
      </Field>
      {changed && (
        <button className="text-btn" onClick={() => edit(undefined)}>
          撤销手动修改，重新按记录整理
        </button>
      )}
    </Modal>
  )
}
