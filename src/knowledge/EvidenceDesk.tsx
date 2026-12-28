import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpenCheck,
  ChevronDown,
  LoaderCircle,
  MessagesSquare,
  Sparkles,
  X,
} from 'lucide-react'
import { typeLabel } from './contract'
import type { KnowledgeHit, KnowledgeProps } from './contract'
import { errorText } from '../studio/model'
import {
  badge,
  chatBundle,
  citationCheck,
  evidencePrompt,
  exportEvidence,
  labelOf,
  verifySelection,
  type Output,
} from './evidence'
import { Dialog, ErrorLine } from './ui'
import type { HitActions } from './Passages'

const examples = [
  ['共识与分歧', '这些来源在哪些问题上有共识，在哪些方面有分歧？请逐条列出依据。'],
  ['提取数据', '逐项提取样本量、指标、数值、单位与时间。缺失项写“未提供”。'],
  ['检查论据', '找出论点及其依据，区分相关性和因果关系，列出仍需查证的内容。'],
]
const labels: Record<Output, string> = {
  note: '笔记',
  document: '办公文档',
  sheet: '证据矩阵工作簿',
  markdown: 'Markdown 文件',
  clipboard: '含出处的文字',
}
const verbs: Record<Output, string> = {
  note: '保存笔记',
  document: '创建文档',
  sheet: '生成表格',
  markdown: '导出',
  clipboard: '复制',
}
export type EvidenceDraft = { prompt: string; answer: string }
interface Props {
  api: KnowledgeProps
  title: string
  project?: string
  hits: KnowledgeHit[]
  draft: EvidenceDraft
  edit: (value: EvidenceDraft) => void
  actions: HitActions
  close: () => void
}
function Answer({ text, total, locate }: { text: string; total: number; locate: (i: number) => void }) {
  const { cited, unknown } = citationCheck(text, total)
  return (
    <section className="lyk-answer">
      <div className="row spread">
        <strong className="row">
          <BookOpenCheck size={17} />
          综合分析
        </strong>
        <small>
          引用了 {cited.size} / {total} 条
        </small>
      </div>
      <p>
        {text.split(/(\[S\d+\])/gi).map((part, i) => {
          if (i % 2 === 0) return part
          const id = Number(part.slice(2, -1))
          return cited.has(id) ? (
            <button key={i} onClick={() => locate(id - 1)} aria-label={'核对证据 ' + id}>
              {part}
            </button>
          ) : (
            <span className="danger" key={i}>
              {part}
            </span>
          )
        })}
      </p>
      {!cited.size && <div className="lyk-stale">回答未提供可核对的来源编号。</div>}
      {unknown.size > 0 && (
        <div className="lyk-stale">
          清单中没有{' '}
          {Array.from(unknown)
            .map((n) => badge(n - 1))
            .join('、')}
          ，请核对相关论断。
        </div>
      )}
      <small>模型生成。编号可定位所选材料，论断是否有依据请对照原文判断。</small>
    </section>
  )
}

export function EvidenceDesk({ api, title, project, hits, draft, edit, actions, close }: Props) {
  const { prompt, answer } = draft
  const [error, fail] = useState('')
  const [success, done] = useState('')
  const [busy, wait] = useState('')
  const [highlight, select] = useState(-1)
  const [output, choose] = useState<Output>('note')
  const request = useRef<AbortController | null>(null)
  const evidence = useRef<(HTMLDetailsElement | null)[]>([])
  const analysis = useRef<HTMLDivElement>(null)
  const latest = useRef(api.notes)
  useEffect(() => {
    latest.current = api.notes
  }, [api.notes])
  useEffect(() => {
    const abort = () => request.current?.abort()
    window.addEventListener('lingyuan:scope-leave', abort)
    return () => {
      abort()
      window.removeEventListener('lingyuan:scope-leave', abort)
    }
  }, [])
  const run = async (type: 'answer' | 'chat' | 'export') => {
    if (request.current) return
    const controller = new AbortController()
    const { signal } = controller
    request.current = controller
    wait(type)
    fail('')
    done('')
    try {
      await verifySelection(api.scope, api.notes, hits, signal)
      if (signal.aborted) return
      if (latest.current !== api.notes) await verifySelection(api.scope, latest.current, hits, signal)
      if (signal.aborted) return
      if (type === 'answer' && api.generate) {
        const response = (await api.generate(evidencePrompt(hits, prompt), signal)).trim()
        if (signal.aborted) return
        if (!response) throw new Error('本次没有返回可用回答，请换一个问题重试。')
        edit({ prompt, answer: response })
        requestAnimationFrame(() => analysis.current?.scrollIntoView({ block: 'start' }))
      } else if (type === 'chat' && api.askChat) {
        const bundle = chatBundle(hits, prompt)
        api.askChat(bundle.prompt, bundle.files)
      } else if (type === 'export') {
        const name = (prompt.trim().split('\n')[0] || title || '证据摘录').slice(0, 64)
        done(await exportEvidence(output, api, project, hits, name, prompt, answer, signal))
        requestAnimationFrame(() => analysis.current?.scrollIntoView({ block: 'end' }))
      }
    } catch (err) {
      if (!signal.aborted) {
        fail(errorText(err))
        requestAnimationFrame(() => analysis.current?.scrollIntoView({ block: 'end' }))
      }
    } finally {
      wait('')
      request.current = null
    }
  }
  const locate = (index: number) => {
    select(index)
    const element = evidence.current[index]
    if (!element) return
    element.open = true
    element.scrollIntoView({ block: 'center' })
    element.querySelector('summary')?.focus({ preventScroll: true })
  }
  const update = (value: string) => {
    edit({ prompt: value, answer: '' })
    done('')
    fail('')
  }
  const stop = () => {
    request.current?.abort()
    close()
  }
  const total = hits.reduce((sum, hit) => sum + hit.quote.length, 0)
  return (
    <Dialog
      title="整理证据"
      hint={hits.length + ' 条摘录 · ' + total.toLocaleString() + ' 字'}
      close={stop}
      wide
      footer={
        <>
          <div className="lyk-export">
            <select
              className="input"
              aria-label="成果格式"
              value={output}
              disabled={!!busy}
              onChange={(e) => {
                choose(e.target.value as Output)
                done('')
              }}
            >
              {(Object.keys(labels) as Output[])
                .filter((k) => k !== 'markdown' || api.saveFile)
                .map((k) => (
                  <option key={k} value={k}>
                    {labels[k]}
                  </option>
                ))}
            </select>
            <button className="btn" onClick={() => void run('export')} disabled={!!busy}>
              {busy === 'export' ? '处理中…' : verbs[output]}
            </button>
          </div>
          {api.askChat && (
            <button className="btn" onClick={() => void run('chat')} disabled={!!busy}>
              <MessagesSquare size={16} />
              带入对话
            </button>
          )}
          {api.generate &&
            (busy === 'answer' ? (
              <button className="btn negative" onClick={() => request.current?.abort()}>
                <LoaderCircle size={15} className="spin" />
                停止回答
              </button>
            ) : (
              <button className="btn primary" onClick={() => void run('answer')} disabled={!!busy}>
                <Sparkles size={16} />
                {answer ? '重新回答' : '据此回答'}
              </button>
            ))}
        </>
      }
    >
      <div className="lyk-evidence">
        <div className="lyk-excerpts">
          {hits.map((hit, i) => (
            <div className="lyk-excerpt" key={hit.id} data-highlight={highlight === i}>
              <details
                ref={(element) => {
                  evidence.current[i] = element
                }}
              >
                <summary>
                  <span className="lyk-number">{badge(i)}</span>
                  <span>{labelOf(hit)}</span>
                  <ChevronDown size={15} />
                </summary>
                <div className="row spread">
                  <small>{typeLabel[hit.kind || 'text']}</small>
                  <button className="text-btn" onClick={() => actions.original(hit.source, hit)}>
                    打开原文 <ArrowUpRight size={14} />
                  </button>
                </div>
                <p>{hit.quote}</p>
              </details>
              <button
                className="icon-btn"
                title="移除这条证据"
                aria-label={'移除证据 ' + (i + 1)}
                disabled={!!busy}
                onClick={() => {
                  select(-1)
                  if (hits.length === 1) close()
                  actions.collect(hit)
                }}
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
        <label className="field">
          <span>研究问题</span>
          <textarea
            placeholder="输入想核对的问题，也可以只导出引文清单。"
            rows={3}
            disabled={!!busy}
            value={prompt}
            maxLength={3000}
            onChange={(e) => update(e.target.value)}
          />
        </label>
        <div className="row wrap">
          {examples.map(([label, value]) => (
            <button
              className="chip"
              type="button"
              key={label}
              disabled={!!busy}
              onClick={() => update(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="lyk-caption">
          {api.generate ? '点击回答会把问题和上方摘录（含来源与位置）发送给当前模型。' : ''}
          {api.askChat ? '带入对话会先生成可编辑的草稿。' : ''}
          证据夹中另写的批注和未选段落不会随附。
        </div>
        <div ref={analysis}>
          {answer && <Answer text={answer} total={hits.length} locate={locate} />}
          <ErrorLine message={error} />
          {success && (
            <p role="status" className="success">
              {success}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  )
}
