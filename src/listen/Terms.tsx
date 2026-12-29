import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Headphones, Save, Search } from 'lucide-react'
import { safeError, scope, toast } from '../core/app'
import { readData, writeData } from '../core/storage'
import { Field, Modal, Spinner, Toggle, errorCaption } from '../ui/primitives'
import type { Cue, Transcript } from './exports/model'
import { applyPhrases, termsOf, type Answer, type Finding, type Inquiry } from './speech/phrases'
import { duration } from './edit'
import './terms.css'

type Props = {
  record: Transcript
  rows: Cue[]
  play?: (cue: Cue) => void
  close: () => void
  done: (next: Transcript) => void
}
type Response = { findings: Finding[]; more: boolean }
export default function Terms({ record, rows, play, close, done }: Props) {
  const [owner] = useState(scope)
  const key = 'captions/terms-v1/' + owner
  const [value, enter] = useState('')
  const [saved, setSaved] = useState('')
  const [include, allow] = useState(false)
  const [similar, near] = useState(true)
  const [issue, fail] = useState('')
  const [working, wait] = useState(false)
  const [result, set] = useState<Response>()
  const [choices, select] = useState(new Set<number>())
  const [limit, more] = useState(25)
  const worker = useRef<Worker | undefined>(undefined)
  const field = useRef<HTMLTextAreaElement>(null)
  const index = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows])
  const report = useRef<HTMLDivElement>(null)
  const edited = useRef(false)
  useEffect(() => {
    let live = true
    void readData(key, '')
      .then((s) => {
        if (!live) return
        if (!edited.current) enter(s)
        setSaved(s)
      })
      .catch((e) => {
        if (live) fail(safeError(e))
      })
    return () => {
      live = false
      worker.current?.terminate()
    }
  }, [key])
  const reset = () => {
    worker.current?.terminate()
    worker.current = undefined
    set(undefined)
    select(new Set())
    more(25)
    fail('')
    wait(false)
  }
  const keep = async () => {
    try {
      termsOf(value)
      if (scope() !== owner) return
      await writeData(key, value.trim() ? value : null)
      setSaved(value)
      toast(value.trim() ? '常用词已保存在本机。' : '已清除本机常用词。')
    } catch (e) {
      fail(safeError(e))
    }
  }
  const run = () => {
    reset()
    try {
      const terms = termsOf(value)
      if (!terms.length) throw Error('请先填入要核对的词。')
      const items = rows
        .filter((c) => c.text.trim() && (include || !c.verified))
        .map(({ id, text }) => ({ id, text }))
      if (!items.length) throw Error('当前范围没有未核对的文字，请调整筛选或勾选已核对片段。')
      const job = (worker.current = new Worker(new URL('./speech/phrases.worker.ts', import.meta.url), {
        type: 'module',
        name: '灵元 · 常用词',
      }))
      wait(true)
      job.onmessage = ({ data }: MessageEvent<Answer>) => {
        if (worker.current !== job) return
        job.terminate()
        worker.current = undefined
        wait(false)
        if ('issue' in data) fail(data.issue)
        else {
          set(data)
          requestAnimationFrame(() => report.current?.scrollIntoView({ block: 'nearest' }))
        }
      }
      job.onerror = () => {
        if (worker.current === job) {
          reset()
          fail('常用词分析未完成，请缩小选段后重试。')
        }
      }
      job.postMessage({ items, terms, similar } satisfies Inquiry)
    } catch (e) {
      fail(safeError(e))
    }
  }
  const apply = () => {
    if (!result || !choices.size) return
    try {
      const next = applyPhrases(
        record,
        result.findings.filter((_, i) => choices.has(i)),
      )
      done(next)
      close()
      toast('已修改 ' + choices.size + ' 处。改动后的片段请重新核实。')
    } catch (e) {
      fail(safeError(e))
    }
  }
  const targets = rows.filter((c) => include || !c.verified).length
  return (
    <Modal
      title="常用词核对"
      hint="逐行输入正确写法，在文字稿里找读音相近的词。拼音匹配忽略声调，多音字可能不准确。请回听后勾选。"
      extra="lya-form"
      close={close}
      foot={
        <>
          <button className="btn" disabled={!value.trim() || working} onClick={run}>
            {working ? <Spinner /> : <Search size={15} />}查找候选
          </button>
          <button className="btn primary" disabled={!choices.size || working} onClick={apply}>
            <Check size={15} />
            采用 {choices.size} 处
          </button>
        </>
      }
    >
      <div className="form-stack">
        <Field
          label="常用词或指定改法"
          hint="可输入 2 至 16 个汉字。指定改法可用英文和数字。每行一条，最多 200 行。"
        >
          <textarea
            ref={field}
            aria-label="常用词"
            rows={4}
            value={value}
            maxLength={26400}
            placeholder={'灵元\n五个小组\n九个人\n中午之前 => 周五之前'}
            onChange={(e) => {
              edited.current = true
              reset()
              enter(e.target.value)
            }}
          />
        </Field>
        <div className="row spread wrap">
          <small>本机 · {targets} 段参与查找</small>
          <button className="text-btn" disabled={saved === value} onClick={() => void keep()}>
            <Save size={14} />
            {value.trim() ? '保存本机词表' : '清除已存词表'}
          </button>
        </div>
        <div className="row spread">
          也查常见近音和前后鼻音
          <Toggle
            label="也查近音"
            value={similar}
            onChange={(value) => {
              reset()
              near(value)
            }}
          />
        </div>
        <div className="row spread">
          包含已核对片段
          <Toggle
            label="包含已核对片段"
            value={include}
            onChange={(value) => {
              reset()
              allow(value)
            }}
          />
        </div>
        {result && (
          <div className="lya-term-cards" ref={report}>
            <p>
              {result.findings.length
                ? '发现 ' + result.findings.length + ' 个候选，默认全部保留原文。'
                : '本次范围没有找到候选。'}
              {result.more && '只列出前 500 处，可分段查找。'}
            </p>
            {result.findings.slice(0, limit).map((hit, i) => {
              const row = index.get(hit.id)!
              const start = Math.max(0, hit.start - 26),
                end = hit.start + hit.before.length
              return (
                <article key={i} data-choice={choices.has(i)}>
                  <header>
                    <label>
                      <input
                        type="checkbox"
                        aria-label={'采用常用词第 ' + (i + 1) + ' 处'}
                        checked={choices.has(i)}
                        onChange={(e) => {
                          const next = new Set(choices)
                          if (e.target.checked) next.add(i)
                          else next.delete(i)
                          fail('')
                          select(next)
                        }}
                      />
                      <del>{hit.before}</del>
                      <ArrowRight size={13} />
                      <b>{hit.after}</b>
                    </label>
                    <small>
                      {hit.match === 'similar' ? '近音' : hit.match === 'same' ? '同音' : '指定改法'} ·{' '}
                      {duration(row.start)}
                    </small>
                  </header>
                  <p>
                    {start ? '…' : ''}
                    {row.text.slice(start, hit.start)}
                    <mark>{hit.before}</mark>
                    {row.text.slice(end, end + 26)}
                    {end + 26 < row.text.length ? '…' : ''}
                  </p>
                  {play && (
                    <button className="text-btn" onClick={() => play(row)}>
                      <Headphones size={14} />
                      回听或暂停
                    </button>
                  )}
                </article>
              )
            })}
            {result.findings.length > limit && (
              <button className="text-btn" onClick={() => more((n) => n + 35)}>
                继续显示
              </button>
            )}
          </div>
        )}
        {errorCaption(issue)}
        <small>
          点击「保存本机词表」才会保留这些词。词表不会发送给模型。修改后的正文会用于你主动选择的导出或摘录。
        </small>
      </div>
    </Modal>
  )
}
