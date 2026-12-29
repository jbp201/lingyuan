import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Captions,
  Check,
  Download,
  Send,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType2,
  LoaderCircle,
  Square,
  Subtitles,
} from 'lucide-react'
import { Modal } from '../../ui/primitives'
import { platform } from '../../platform'
import { transcriptLimits, type Transcript } from './model'
import { aliasesFor } from './privacy'
import {
  canAnnotate,
  canAssign,
  category,
  initialOptions,
  optionalTime,
  plan,
  products,
  type Options,
  type Product,
  type Scope,
  type Speakers,
} from './plan'
import { transcriptOf } from './validate'
import { Preview } from './Preview'
import { render } from './files'
import './exports.css'

export { importTranscript } from './import'
export { transcriptLimits } from './model'
export type { Cue, Transcript } from './model'

export interface ExportProps {
  record: Transcript
  selected?: string[]
  close: () => void
}
const formats = [
  ['srt', Subtitles, 'SRT', '通用字幕'],
  ['vtt', Captions, 'WebVTT', '网页字幕'],
  ['txt', FileType2, 'TXT', '纯文字稿'],
  ['interview', FileText, 'Word', '访谈与纪要'],
  ['actions', FileSpreadsheet, 'Excel', '行动与校对'],
  ['copy', FileJson, 'JSON', '工作副本'],
] as const
const reset = {
  names: 'none' as const,
  replaceNames: false,
  note: false,
  owner: false,
  due: false,
  status: false,
  score: false,
  appendix: false,
}
const err = (e: unknown) => (e instanceof Error ? e.message : '生成失败，请检查可用空间或缩小导出范围。')

function Choice<T extends string>({
  label,
  items,
  value,
  change,
}: {
  label: string
  items: [T, string][]
  value: T
  change: (v: T) => void
}) {
  return (
    <div className="lyce-options" role="group" aria-label={label}>
      {items.map(([key, name]) => (
        <button type="button" aria-pressed={key === value} key={key} onClick={() => change(key)}>
          {name}
        </button>
      ))}
    </div>
  )
}
function Toggle({
  value,
  change,
  children,
}: {
  value: boolean
  change: (v: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="lyce-toggle">
      <input type="checkbox" checked={value} onChange={(e) => change(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

function counts(record: Transcript) {
  const { cues } = record
  return {
    all: cues.length,
    pinned: cues.filter((c) => c.pinned).length,
    marked: cues.filter((c) => c.mark).length,
    pending: cues.filter((c) => !c.verified).length,
    notes: cues.filter((c) => !!c.note?.trim()).length,
    speakers: cues.some((c) => !!c.speaker?.trim()),
    score: cues.some((c) => c.score !== undefined),
  }
}
interface ControlsProps {
  record: Transcript
  selected: number
  options: Options
  set: (opts: Partial<Options>) => void
  format: (p: Product) => void
}
function Aliases({ record, options: o, set }: Pick<ControlsProps, 'record' | 'options' | 'set'>) {
  const [open, reveal] = useState(false)
  const [query, search] = useState('')
  const [limit, more] = useState(15)
  const aliases = useMemo(() => aliasesFor(record, o.aliases), [record, o.aliases])
  const term = query.trim().toLowerCase()
  const rows = open ? [...aliases.names].filter(([raw]) => raw.toLowerCase().includes(term)) : []
  return (
    <>
      <small>按整稿首次出现编号，相同发言人标签共用代号。同名的不同人，请先回编辑器区分。</small>
      <details className="lyce-aliases" onToggle={(e) => reveal(e.currentTarget.open)}>
        <summary>设置临时代号 · 展开显示原名</summary>
        {open && (
          <>
            {aliases.names.size > 12 && (
              <input
                className="input"
                aria-label="按发言人原名查找"
                type="search"
                value={query}
                placeholder="按原名查找"
                onChange={(e) => {
                  search(e.target.value)
                  more(15)
                }}
              />
            )}
            <div className="lyce-name-list">
              {rows.slice(0, limit).map(([raw, alias]) => (
                <label key={raw}>
                  <span>{raw}</span>
                  <input
                    type="text"
                    aria-label={raw + ' 的临时代号'}
                    className="input"
                    maxLength={40}
                    value={o.aliases.get(raw) ?? ''}
                    placeholder={alias}
                    onChange={(e) => {
                      const next = new Map(o.aliases)
                      if (e.target.value) next.set(raw, e.target.value)
                      else next.delete(raw)
                      set({ aliases: next })
                    }}
                  />
                </label>
              ))}
              {rows.length > limit && (
                <button type="button" className="btn sm" onClick={() => more(limit + 15)}>
                  继续显示
                </button>
              )}
              {!rows.length && <small>未找到匹配的发言人。</small>}
            </div>
            {!!o.aliases.size && (
              <button type="button" className="lyce-use-title" onClick={() => set({ aliases: new Map() })}>
                恢复默认代号
              </button>
            )}
            <small>对应关系仅在这次面板中保留，留空使用自动编号。</small>
          </>
        )}
      </details>
      <Toggle value={o.replaceNames} change={(replaceNames) => set({ replaceNames })}>
        正文等字段中的同名也换成代号
      </Toggle>
      {o.replaceNames && (
        <small className="lyce-warn">仅按整稿已登记名称逐字替换。短名字可能命中普通词，请核对预览。</small>
      )}
    </>
  )
}
function Controls({ record, selected, options: o, set, format }: ControlsProps) {
  const stat = useMemo(() => counts(record), [record])
  const kind = category(o.product),
    product = o.product
  const captions = kind === 'subtitle'
  const area = (next: Partial<Options>) => set({ ...reset, ...next })
  return (
    <section className="lyce-controls" aria-label="导出选项">
      {kind === 'word' && (
        <Choice<Product>
          label="Word 内容"
          value={product}
          change={format}
          items={[
            ['interview', '访谈稿'],
            ['minutes', '会议纪要'],
          ]}
        />
      )}
      {kind === 'excel' && (
        <Choice<Product>
          label="Excel 内容"
          value={product}
          change={format}
          items={[
            ['actions', '行动表'],
            ['review', '逐段校对表'],
          ]}
        />
      )}
      <label className="field">
        <span>导出范围</span>
        <select
          aria-label="导出范围"
          value={o.scope}
          onChange={(e) =>
            area({
              scope: e.target.value as Scope,
              onlyVerified: e.target.value === 'pending' ? false : o.onlyVerified,
            })
          }
        >
          <option value="all">全部片段 · {stat.all.toLocaleString()}</option>
          <option value="selected" disabled={!selected}>
            所选片段 · {selected.toLocaleString()}
          </option>
          <option value="pinned" disabled={!stat.pinned}>
            星标片段 · {stat.pinned.toLocaleString()}
          </option>
          <option value="marked" disabled={!stat.marked}>
            有会议标记 · {stat.marked.toLocaleString()}
          </option>
          <option value="pending" disabled={!stat.pending}>
            待核对片段 · {stat.pending.toLocaleString()}
          </option>
        </select>
      </label>
      <div className="lyce-row">
        {o.scope !== 'pending' && (
          <Toggle value={o.onlyVerified} change={(onlyVerified) => area({ onlyVerified })}>
            仅已核对
          </Toggle>
        )}
        <Toggle value={o.byTime} change={(byTime) => area({ byTime })}>
          限定时间段
        </Toggle>
      </div>
      {o.byTime && (
        <>
          <div className="lyce-pair">
            <label className="field">
              <span>开始时间</span>
              <input
                aria-label="开始时间"
                maxLength={16}
                value={o.from}
                onChange={(e) => area({ from: e.target.value })}
              />
            </label>
            <label className="field">
              <span>结束时间</span>
              <input
                aria-label="结束时间"
                maxLength={16}
                value={o.to}
                onChange={(e) => area({ to: e.target.value })}
              />
            </label>
          </div>
          <small>输入秒数或时分秒。只取完全位于范围内的片段，跨界整句会略过。</small>
        </>
      )}
      {kind !== 'copy' && (
        <>
          <hr />
          <label className="field">
            <span>{kind === 'word' || kind === 'excel' ? '交付标题与文件名' : '文件名'}</span>
            <input
              aria-label="交付名称"
              maxLength={transcriptLimits.title}
              placeholder={products[product].title}
              value={o.title}
              onChange={(e) => set({ title: e.target.value })}
            />
          </label>
          {record.title && (
            <button type="button" className="lyce-use-title" onClick={() => set({ title: record.title })}>
              使用稿件标题
            </button>
          )}
          {stat.speakers && (
            <>
              <strong>发言人</strong>
              <Choice<Speakers>
                label="发言人"
                value={o.names}
                change={(names) => set({ names, replaceNames: false })}
                items={[
                  ['none', '隐藏'],
                  ['alias', '编为代号'],
                  ['original', '保留原名'],
                ]}
              />
              {o.names === 'alias' && <Aliases record={record} options={o} set={set} />}
              {o.names !== 'none' && product === 'vtt' && (
                <small>使用标准 &lt;v&gt; 发言人标签。部分播放器不会直接显示名称。</small>
              )}
            </>
          )}
          {captions && (
            <>
              <label className="field">
                <span>字幕折行</span>
                <select
                  aria-label="字幕折行"
                  value={o.wrap}
                  onChange={(e) => set({ wrap: +e.target.value })}
                >
                  <option value="0">保留原换行</option>
                  {[16, 22, 28, 32].map((n) => (
                    <option value={n} key={n}>
                      每行约 {n} 个全角字符
                    </option>
                  ))}
                </select>
              </label>
              <Toggle value={o.zero} change={(zero) => set({ zero })}>
                首段从零开始
              </Toggle>
              <small>折行不改变时间。首段归零会整体平移，保留中间的停顿。</small>
            </>
          )}
          {optionalTime(product) && (
            <Toggle value={o.showTime} change={(showTime) => set({ showTime })}>
              保留起止时间
            </Toggle>
          )}
          {product === 'minutes' && (
            <>
              <small>纪要按决议、行动项和问题排列已标记的发言。请核对原话和署名。</small>
              <Toggle value={o.appendix} change={(appendix) => set({ appendix })}>
                在末尾附未标记的讨论原文
              </Toggle>
            </>
          )}
          {product === 'actions' && (
            <small>只收录标为行动的片段。负责人、期限默认留空，跟进状态可在 Excel 内填写。</small>
          )}
          {canAnnotate(product) && (
            <>
              <hr />
              <strong>附加内容</strong>
              {canAssign(product) && (
                <div className="lyce-row">
                  <Toggle value={o.owner} change={(owner) => set({ owner })}>
                    附行动负责人
                  </Toggle>
                  <Toggle value={o.due} change={(due) => set({ due })}>
                    附期限
                  </Toggle>
                </div>
              )}
              {!!stat.notes && (
                <Toggle value={o.note} change={(note) => set({ note })}>
                  附个人备注
                </Toggle>
              )}
              <Toggle value={o.status} change={(status) => set({ status })}>
                附核对状态、星标和会议标记
              </Toggle>
              {product === 'review' && stat.score && (
                <>
                  <Toggle value={o.score} change={(score) => set({ score })}>
                    附识别分数
                  </Toggle>
                  {o.score && <small>分数仅供复听排序参考，缺失的分数留空。</small>}
                </>
              )}
              {(o.note || o.owner || o.due) && (
                <small className="lyce-warn">
                  文件会带上勾选的信息。
                  {o.owner && o.names === 'alias' && !o.replaceNames ? '发言人代号目前不替换负责人。' : ''}
                  请先确认收件范围。
                </small>
              )}
            </>
          )}
          <hr />
          <Toggle value={o.hideTerms} change={(hideTerms) => set({ hideTerms })}>
            隐去指定文字
          </Toggle>
          {o.hideTerms && (
            <label className="field">
              <span>逐字匹配 · 每行一项</span>
              <textarea
                aria-label="要隐去的文字"
                rows={3}
                value={o.terms}
                placeholder="姓名、学号、联系方式等"
                onChange={(e) => set({ terms: e.target.value })}
              />
              <small>
                区分大小写，重叠时同起点长词优先。只替换本次交付中的一致原文，请核对异体、简称及拆开的表述。
              </small>
            </label>
          )}
        </>
      )}
    </section>
  )
}

export default function TranscriptExport({ record, selected, close }: ExportProps) {
  const [input] = useState(() => {
    try {
      return { record: transcriptOf(record, false), selected: selected?.slice() }
    } catch (e) {
      return { error: err(e) }
    }
  })
  const [options, change] = useState(() => initialOptions(record, selected))
  const deferred = useDeferredValue(options)
  const [agreed, consent] = useState(false)
  const [busy, progress] = useState('')
  const [saving, wait] = useState(false)
  const [error, fail] = useState('')
  const [message, notify] = useState('')
  const active = useRef<AbortController | undefined>(undefined)
  const preview = useRef<HTMLDivElement>(null)
  useEffect(() => {
    preview.current?.scrollTo(0, 0)
    preview.current?.parentElement?.querySelector<HTMLElement>('.lyce-controls')?.scrollTo(0, 0)
  }, [options.product])
  const [atPreview, location] = useState(false)
  useEffect(() => {
    const target = preview.current,
      frame = target?.closest<HTMLElement>('.modal-scroll')
    if (!target || !frame) return
    function check() {
      if (!target || !frame) return
      const top = target.getBoundingClientRect().top - frame.getBoundingClientRect().top
      location(
        frame.scrollTop > 30 && (top < 50 || frame.scrollHeight - frame.clientHeight - frame.scrollTop < 8),
      )
    }
    const observer = new ResizeObserver(check)
    observer.observe(target)
    observer.observe(frame)
    frame.addEventListener('scroll', check, { passive: true })
    check()
    return () => {
      observer.disconnect()
      frame.removeEventListener('scroll', check)
    }
  }, [])
  const result = useMemo(() => {
    if (!input.record) return { error: input.error }
    try {
      return { value: plan(input.record, input.selected, deferred) }
    } catch (e) {
      return { error: err(e) }
    }
  }, [input, deferred])
  const updating = options !== deferred
  const value = updating ? undefined : result.value
  const product = options.product
  const problem = error || (updating ? '' : result.error)
  const locked = !!busy
  function set(next: Partial<Options>) {
    fail('')
    notify('')
    consent(false)
    change({ ...options, ...next })
  }
  function format(next: Product) {
    if (next === product) return
    set({ ...reset, product: next, title: '', showTime: true, zero: false })
  }
  useEffect(() => {
    const stop = () => active.current?.abort()
    window.addEventListener('lingyuan:scope-leave', stop)
    window.addEventListener('lingyuan:sign-out', stop)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', stop)
      window.removeEventListener('lingyuan:sign-out', stop)
      stop()
    }
  }, [])
  function dismiss() {
    if (active.current) {
      if (!saving) active.current.abort()
      return
    }
    close()
  }
  async function download(peer = false) {
    if (!value || active.current || (value.kind === 'copy' && !agreed)) return
    const controller = (active.current = new AbortController()),
      signal = controller.signal
    progress('正在本机整理…')
    fail('')
    notify('')
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      const file = await render(value, signal, (msg) => {
        if (!signal.aborted) progress(msg)
      })
      signal.throwIfAborted()
      wait(true)
      if (peer) {
        if (file.bytes.byteLength > 16 * 1024 * 1024)
          throw Error('单次接力支持 16 MB 以内的文件，请缩小导出范围。')
        const { beginSend } = await import('../../ui/Reach')
        signal.throwIfAborted()
        close()
        beginSend({ file: new File([Uint8Array.from(file.bytes)], file.name, { type: file.mime }) })
        return
      }
      progress('请在系统中选择保存位置')
      await platform.saveFile(file.name, file.mime, file.bytes)
      if (!signal.aborted) notify('已交给系统保存 ' + file.name)
    } catch (e) {
      if (!signal.aborted) fail(err(e))
    } finally {
      if (active.current === controller) {
        active.current = undefined
        wait(false)
        progress('')
        if (signal.aborted) notify('已停止，文字稿保持不变。')
      }
    }
  }
  return (
    <Modal
      title="导出文字稿与字幕"
      wide
      extra="lyce-export"
      close={dismiss}
      foot={
        <>
          <div className="lyce-foot" role={problem ? 'alert' : 'status'}>
            {locked ? (
              <>
                <LoaderCircle size={16} className="spin" />
                <span>{busy}</span>
              </>
            ) : problem ? (
              <span className="danger">{problem}</span>
            ) : message ? (
              <>
                <Check size={16} />
                <span>{message}</span>
              </>
            ) : (
              <span>{updating ? '正在更新预览…' : value?.filename}</span>
            )}
          </div>
          {locked ? (
            saving ? null : (
              <button type="button" className="btn" onClick={dismiss}>
                <Square size={15} />
                停止
              </button>
            )
          ) : (
            <>
              <button type="button" className="btn lyce-back" onClick={dismiss}>
                返回编辑
              </button>
              {value && (
                <button
                  type="button"
                  className="btn lyce-jump"
                  onClick={() =>
                    atPreview
                      ? preview.current?.closest<HTMLElement>('.modal-scroll')?.scrollTo(0, 0)
                      : preview.current?.scrollIntoView({ block: 'start' })
                  }
                >
                  {atPreview ? '选项' : '预览'}
                </button>
              )}
              <button
                type="button"
                className="btn primary"
                disabled={!value || (product === 'copy' && !agreed)}
                onClick={() => void download()}
              >
                <Download size={17} />
                保存 {product === 'copy' ? '工作副本' : products[product].ext.toUpperCase()}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="lyce-body" inert={locked}>
        <div className="lyce-formats" role="group" aria-label="输出格式">
          {formats.map(([id, Icon, name, detail]) => {
            const chosen =
              product === id ||
              (id === 'interview' && product === 'minutes') ||
              (id === 'actions' && product === 'review')
            return (
              <button
                type="button"
                key={id}
                aria-label={name}
                aria-pressed={chosen}
                onClick={() => {
                  if (!chosen) format(id)
                }}
              >
                <Icon size={19} />
                <strong>{name}</strong>
                <small>{detail}</small>
              </button>
            )
          })}
        </div>
        <div className="lyce-layout">
          {input.record && (
            <Controls
              record={input.record}
              selected={new Set(input.selected ?? []).size}
              options={options}
              set={set}
              format={format}
            />
          )}
          <div className="lyce-output" ref={preview}>
            {value ? (
              <Preview value={value} />
            ) : (
              <p className="lyce-fallback">{updating ? '更新预览…' : problem}</p>
            )}
            {value?.kind === 'copy' && (
              <Toggle value={agreed} change={consent}>
                我了解此 JSON 未加密，确认保留当前范围内的全部字段。
              </Toggle>
            )}
            {value && (
              <button
                className="btn sm lyce-peer"
                type="button"
                disabled={!!busy || (value.kind === 'copy' && !agreed)}
                onClick={() => void download(true)}
              >
                <Send size={15} />
                将预览文件发到配对设备
              </button>
            )}
            {value?.kind === 'delivery' && options.hideTerms && (
              <small>本次隐去 {value.replaced.toLocaleString()} 处，原稿保持不变。</small>
            )}
            {value?.kind === 'delivery' && options.replaceNames && (
              <small>已在正文等字段中替换 {value.swapped.toLocaleString()} 处发言人名称。</small>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
