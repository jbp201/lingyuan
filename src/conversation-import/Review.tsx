import { useMemo, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, LockKeyhole, MessagesSquare } from 'lucide-react'
import { openThread, short, toast, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import { IconButton, Modal, Toggle, errorCaption } from '../ui/primitives'
import { sourceName, type Candidate } from './model'

export const day = (value: number) => (value ? new Date(value).toLocaleDateString('zh-CN') : '日期未知')
const pageLength = 12

export function ReadOne({
  item,
  close,
  existing,
  chosen,
  choose,
}: {
  item: Candidate
  close: () => void
  existing?: string
  chosen: boolean
  choose: () => void
}) {
  const rows = item.messages
  const [page, move] = useState(0)
  const start = page * pageLength
  const end = Math.min(rows.length, start + pageLength)
  return (
    <Modal
      title={item.title}
      hint={sourceName(item.source) + ' · ' + day(item.updated) + ' · ' + rows.length + ' 条消息'}
      extra="ly-archive-preview"
      wide
      close={close}
      foot={
        <>
          <button type="button" className="btn" onClick={close}>
            <ArrowLeft size={15} />
            返回
          </button>
          {existing ? (
            <button className="btn primary" onClick={() => openThread(existing)}>
              打开本机对话
            </button>
          ) : (
            <button
              className="btn primary"
              onClick={() => {
                choose()
                close()
              }}
            >
              {chosen ? '取消选择' : '选择这条对话'}
            </button>
          )}
        </>
      }
    >
      {!!item.omitted && (
        <p className="footnote">本条有 {item.omitted} 处内容未保留。只显示所选分支的可见文字。</p>
      )}
      {rows.length > pageLength && (
        <nav aria-label="消息翻页">
          <IconButton icon={ChevronLeft} disabled={!page} label="前一页" onClick={() => move(page - 1)} />
          <span>
            {start + 1}–{end} / {rows.length}
          </span>
          <IconButton
            icon={ChevronRight}
            disabled={end === rows.length}
            label="后一页"
            onClick={() => move(page + 1)}
          />
        </nav>
      )}
      <div key={page} className="ly-archive-transcript" tabIndex={0} aria-label="导入前预览">
        {rows.slice(start, end).map((row, i) => (
          <section key={i}>
            <header>
              <strong>{row.role === 'user' ? '我' : sourceName(item.source)}</strong>
              <small>{day(row.at)}</small>
              <IconButton
                label="复制这段文字"
                size={14}
                icon={Copy}
                onClick={() =>
                  void copyText(row.text)
                    .then(() => toast('已复制'))
                    .catch(warn)
                }
              />
            </header>
            <div dir="auto">{row.text}</div>
          </section>
        ))}
      </div>
    </Modal>
  )
}

export function Review({
  items,
  close,
  commit,
  busy,
  error,
}: {
  items: Candidate[]
  close: () => void
  commit: (include: boolean) => void
  busy: boolean
  error: string
}) {
  const [include, toggle] = useState(false)
  const size = useMemo(() => items.reduce((n, t) => n + t.messages.length, 0), [items])
  return (
    <Modal
      small
      extra="ly-archive-confirm"
      title="核对导入范围"
      hint={items.length + ' 条对话 · ' + size.toLocaleString('zh-CN') + ' 条消息'}
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" onClick={close} disabled={busy}>
            返回
          </button>
          <button className="btn primary" onClick={() => commit(include)} disabled={busy || !items.length}>
            {busy ? '正在保存' : '导入到本机'}
          </button>
        </>
      }
    >
      <ul aria-label="即将导入的对话">
        {items.map((item) => (
          <li key={item.key}>
            <MessagesSquare size={15} />
            <span>{short(item.title, 100)}</span>
            <small>{sourceName(item.source)}</small>
          </li>
        ))}
      </ul>
      <div className="ly-archive-choice">
        <span>
          <strong>接着聊时带入旧问答</strong>
          <small>
            {include
              ? '发送时会按上下文容量把旧问答提供给所选模型。'
              : '默认不带上文，之后也能在对话里切换。'}
          </small>
        </span>
        <Toggle label="接着聊时带入旧问答" value={include} disabled={busy} onChange={toggle} />
      </div>
      <p className="footnote">
        <LockKeyhole size={14} /> 每条都保存为仅本机的独立对话。保留已有记录，导入时不调用模型。
      </p>
      {errorCaption(error)}
    </Modal>
  )
}
