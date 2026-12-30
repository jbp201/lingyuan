import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileOutput, Send } from 'lucide-react'
import { toast } from '../../../core/app'
import { useCode } from '../../../core/workspace'
import { redact } from '../../../engine/common'
import { Modal, Spinner } from '../../../ui/primitives'
import type { TerminalEntry } from '../../workspace'
import { maxReply } from './names'
import './agent.css'

const Results = lazy(() => import('../Results'))
const states = { finished: '已完成', timeout: '已超时', failed: '运行失败', cancelled: '已停止' }
export const statusOf = (row: TerminalEntry) => (row.result ? states[row.result.status] : '运行结束')

type Return = { send: (text: string) => void; keep: () => void }
export function Output({ row, close, reply }: { row: TerminalEntry; close: () => void; reply?: Return }) {
  const [extra, show] = useState(false)
  const [text, write] = useState('')
  const [selected, count] = useState(0)
  const [checked, confirm] = useState(false)
  const [issue, problem] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const displayed = row.output.replace(/\r\n?/g, '\n')
  useEffect(() => {
    const box = field.current
    if (!box) return
    const read = () => count(box.selectionEnd - box.selectionStart)
    box.addEventListener('select', read)
    box.addEventListener('selectionchange', read)
    return () => {
      box.removeEventListener('select', read)
      box.removeEventListener('selectionchange', read)
    }
  }, [])
  const unsafe = redact(text) !== text
  const tooLong = text.length > maxReply
  const update = (next: string) => {
    write(next)
    confirm(false)
    problem('')
  }
  function copySelection() {
    const box = field.current
    if (!box) return
    const value = box.value.slice(box.selectionStart, box.selectionEnd)
    if (value) update(value)
  }
  function transmit() {
    if (!reply || !checked || tooLong || unsafe || !text.trim()) return
    try {
      reply.send(text)
    } catch (e) {
      problem(e instanceof Error ? e.message : '请重新核对范围。')
    }
  }
  const local = (
    <div className="lyc-local-output">
      <div>
        <strong>本机控制台</strong>
        <small>
          {displayed.length.toLocaleString()} 字符{row.result?.truncated && ' · 已截断'}
        </small>
        {row.pythonResult && (
          <button type="button" className="text-btn" onClick={() => show(true)}>
            <FileOutput size={15} />
            查看图表与文件
          </button>
        )}
      </div>
      <textarea
        ref={field}
        aria-label="本次本机控制台输出"
        value={displayed}
        readOnly

        placeholder="没有文字输出。"
      />
      {reply && (
        <div>
          <button className="btn sm" type="button" disabled={!selected} onClick={copySelection}>
            使用选中文字{selected ? ' · ' + selected : ''}
          </button>
          <button
            className="btn sm"
            type="button"
            disabled={displayed.length > maxReply}
            title={displayed.length > maxReply ? '超过回传上限，请先选取片段' : undefined}
            onClick={() => update(displayed)}
          >
            使用全部文字
          </button>
        </div>
      )}
    </div>
  )
  return createPortal(
    <Modal
      title={reply ? '核对回传文字' : '本机运行记录'}
      hint={row.title + ' · ' + statusOf(row)}
      close={close}
      wide
      extra="lyc-python-return"
      foot={
        reply ? (
          <>
            <button type="button" className="btn" onClick={reply.keep}>
              仅回传状态
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!checked || tooLong || unsafe || !text.trim()}
              onClick={transmit}
            >
              <Send size={15} />
              确认回传文字
            </button>
          </>
        ) : (
          <button className="btn" onClick={close}>
            关闭
          </button>
        )
      }
    >
      <div className="lyc-return-stack">
        {reply && (
          <p>输出可能含有数据行、路径和报错。只把你确认的文字交给当前模型。生成的文件和图表留在本机。</p>
        )}
        <div className="lyc-python-panes" data-sharing={!!reply}>
          {local}
          {reply && (
            <div className="lyc-local-output">
              <div>
                <strong>将交给模型的文字</strong>
                <small>
                  {text.length.toLocaleString()} / {maxReply.toLocaleString()}
                </small>
                {text && (
                  <button type="button" className="text-btn" onClick={() => update('')}>
                    清空
                  </button>
                )}
              </div>
              <textarea
                aria-label="将交给模型的文字"
                value={text}
                onChange={(e) => update(e.target.value)}
                placeholder="默认留空。可选用控制台片段，或在这里写下你愿意分享的结论。"
              />
              {tooLong && <p role="alert">超过回传上限，请减少文字。</p>}
              {unsafe && (
                <div>
                  <span role="alert">检测到疑似凭据，请先移除。</span>
                  <button className="text-btn" type="button" onClick={() => update(redact(text))}>
                    隐藏疑似凭据
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {reply && (
          <>
            <small>
              回传后模型会继续本轮任务，回复可能引用所发文字，并按对话设置同步。上下文不足时内容可能被截短。控制台操作会替换上一次选择。
            </small>
            <label className="lyc-return-consent">
              <input
                type="checkbox"
                checked={checked}
                disabled={!text.trim() || unsafe || tooLong}
                onChange={(e) => confirm(e.target.checked)}
              />
              我已核对待回传文字，同意交给当前模型。
            </label>
          </>
        )}
        {issue && <p role="alert">{issue}</p>}
      </div>
      {extra && (
        <Suspense fallback={<Spinner />}>
          <Results run={row} close={() => show(false)} />
        </Suspense>
      )}
    </Modal>,
    document.body,
  )
}

export function RecordButton({ reference, entry }: { reference: string; entry: string }) {
  const [row, select] = useState<TerminalEntry>()
  function view() {
    const item = useCode
      .getState()
      .workspace?.getState()
      .runs.find((r) => r.runId === entry && 'project-python:' + r.id === reference)
    if (!item) return toast('本次临时记录已释放或原项目已切换。')
    select(item)
  }
  return (
    <>
      <button type="button" className="text-btn" onClick={view}>
        <FileOutput size={15} />
        查看本机运行记录
      </button>
      {row && <Output row={row} close={() => select(undefined)} />}
    </>
  )
}
