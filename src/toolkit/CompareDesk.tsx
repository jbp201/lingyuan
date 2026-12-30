import { lazy, Suspense, memo, useMemo, useRef, useState, useEffect } from 'react'
import { diffChars } from 'diff'
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Columns2,
  FileInput,
  FileSpreadsheet,
  Search,
  Send,
} from 'lucide-react'
import { platform, isDesktop } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import { localStamp } from '../core/filename'
import { safeError, scope, toast } from '../core/app'
import { Confirm, Field, Modal, Spinner, errorCaption } from '../ui/primitives'
import { TextActions } from './Utilities'
import {
  ceiling,
  combined,
  demoTexts,
  inspectText,
  kinds,
  local,
  place,
  type Report,
  type Decisions,
  type Choice,
  type Edit,
  type Tags,
} from './compare'
import './compare.css'
const ComparePdf = lazy(() => import('./pdf-compare'))
const pdfOf = (file?: File) =>
  file && (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') ? file : undefined

type Slice = 'all' | Tags | 'pending' | 'adopt' | 'keep'
const filters: Record<Slice, string> = {
  all: '全部',
  pending: '待核对',
  number: kinds.number,
  meaning: kinds.meaning,
  space: kinds.space,
  adopt: '采用修改',
  keep: '保留原句',
  text: kinds.text,
}
const per = 14
const fileType =
  '.txt,.md,.tex,.pdf,.docx,.pptx,.xlsx,.csv,.tsv,.json,.yaml,.xml,.css,.html,.ts,.js,.py,.log'
type Passage = { name: string; text: string; typed?: boolean }
const blank: Passage = { name: '', text: '' }
const Words = memo(function Words({ row }: { row: Edit }) {
  const parts =
    row.before.length + row.after.length <= 6500
      ? diffChars(row.before, row.after, { maxEditLength: 700, timeout: 60 })
      : undefined
  return (
    <div className="lycm-versions">
      {(['before', 'after'] as const).map((side) => {
        const prior = side === 'before'
        const ranges = parts?.filter((p) => (prior ? !p.added : !p.removed))
        return (
          <div key={side} data-side={side}>
            <small>
              {prior ? '原稿' : '修改稿'} · 第 {prior ? row.line : row.proposedLine} 行
            </small>
            {!row[side] ? (
              <em>{prior ? '此处新增' : '此处删除'}</em>
            ) : (
              <p>
                {ranges ? (
                  ranges.map((t, i) => (t.added || t.removed ? <mark key={i}>{t.value}</mark> : t.value))
                ) : (
                  <mark>{row[side]}</mark>
                )}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
})
function Source({
  label,
  item,
  patch,
  load,
  busy,
}: {
  label: string
  item: Passage
  patch: (value: Passage) => void
  load: (f: File) => void
  busy: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <section>
      <header>
        <b>{label}</b>
        <button className="text-btn" disabled={busy} onClick={() => ref.current?.click()}>
          <FileInput size={15} />
          打开{label}
        </button>
        <input
          type="file"
          accept={fileType}
          hidden
          ref={ref}
          aria-label={'选取' + label + '文件'}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) load(f)
          }}
        />
      </header>
      <textarea
        aria-label={label + '文字'}
        className="input"
        value={item.text}
        disabled={busy}
        rows={11}
        placeholder={'粘贴' + label + '，或选择 TXT、Word、PDF 等文件'}
        onChange={(e) => patch({ ...item, text: e.target.value, typed: true })}
      />
      <small>
        {item.name && item.name + (item.typed ? ' · 已手改' : '') + '　'}
        {item.text.length.toLocaleString()} / {ceiling.toLocaleString()} 字符
      </small>
    </section>
  )
}
export default function Compare({ close, initial }: { close: () => void; initial?: [File, File] }) {
  const [left, base] = useState<Passage>(blank)
  const [right, next] = useState<Passage>(blank)
  const [pdf, openPdf] = useState(false)
  const [originals, retain] = useState<[File?, File?]>(() => [pdfOf(initial?.[0]), pdfOf(initial?.[1])])
  const [report, set] = useState<Report>()
  const [decisions, choose] = useState<Decisions>(new Map())
  const [term, search] = useState('')
  const [filter, pick] = useState<Slice>('all')
  const [view, show] = useState<'diff' | 'result'>('diff')
  const [page, move] = useState(0)
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const [guard, ask] = useState<'close' | 'edit' | 'reset' | 'example' | 'adopt' | 'keep'>()
  const [owner] = useState(scope)
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!initial) return
    let alive = true
    const read = async () => {
      wait(true)
      const errors: string[] = []
      for (const [i, f] of initial.entries()) {
        try {
          const text = await local(f)
          if (!alive || scope() !== owner) return
          const put = i === 0 ? base : next
          put({ name: f.name, text })
        } catch (e) {
          errors.push(f.name + ' · ' + safeError(e))
        }
      }
      if (alive) {
        fail(errors.join('　'))
        wait(false)
      }
    }
    void read()
    return () => {
      alive = false
    }
  }, [initial, owner])
  const rows = report?.rows || []
  const counts = useMemo(() => {
    const n = { all: rows.length, adopt: 0, keep: 0, pending: 0, number: 0, meaning: 0, space: 0, text: 0 }
    for (const r of rows) {
      n[decisions.get(r.position) || 'pending']++
      for (const k of r.tags) n[k]++
    }
    return n
  }, [rows, decisions])
  const filtered = useMemo(() => {
    const q = term.trim().toLocaleLowerCase()
    return rows.filter((r) => {
      const decision = decisions.get(r.position) || 'pending'
      if (filter !== 'all' && filter !== decision && !r.tags.includes(filter as Tags)) return false
      return !q || r.before.toLocaleLowerCase().includes(q) || r.after.toLocaleLowerCase().includes(q)
    })
  }, [term, rows, filter, decisions])
  const pending = filtered.filter((r) => !decisions.has(r.position))
  const pages = Math.ceil(filtered.length / per)
  const index = Math.max(0, Math.min(page, pages - 1))
  const result = useMemo(() => (report ? combined(report, decisions) : ''), [report, decisions])
  const exit = () => {
    if (!busy) {
      if (left.text || right.text) ask('close')
      else close()
    }
  }
  const scroll = () => {
    const node = top.current?.closest('.modal-scroll')
    if (node) node.scrollTop = 0
  }
  const load = async (f: File, put: (item: Passage) => void) => {
    if (busy) return
    retain(([a, b]) => (put === base ? [pdfOf(f), b] : [a, pdfOf(f)]))
    wait(true)
    fail('')
    try {
      const text = await local(f)
      if (scope() === owner) put({ text, name: f.name })
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const compare = () => {
    fail('')
    try {
      const value = inspectText(left.text, right.text)
      set(value)
      show('diff')
      search('')
      pick('all')
      move(0)
      choose(new Map())
      scroll()
    } catch (e) {
      fail(safeError(e))
    }
  }
  const apply = (which: Edit[], what?: Choice) => {
    const choices = new Map(decisions)
    for (const row of which)
      if (what) choices.set(row.position, what)
      else choices.delete(row.position)
    choose(choices)
  }
  const change = (key: typeof guard) => {
    if (key === 'close') close()
    if (key === 'edit') {
      set(undefined)
      choose(new Map())
      fail('')
      scroll()
    }
    if (key === 'reset') choose(new Map())
    if (key === 'example') {
      retain([])
      base({ name: '模拟材料 · 讨论稿', text: demoTexts[0] })
      next({ name: '模拟材料 · 送审稿', text: demoTexts[1] })
      fail('')
    }
    if (key === 'adopt' || key === 'keep') apply(pending, key)
  }
  const write = async (send: boolean) => {
    if (!report || busy) return
    wait(true)
    fail('')
    try {
      const { checklist } = await import('./spreadsheet')
      const bytes = await checklist(report, decisions)
      if (scope() !== owner) return
      const name = '文字核对-' + localStamp() + '.xlsx'
      const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      if (send) {
        const { beginSend } = await import('../ui/Reach')
        if (scope() !== owner) return
        beginSend({ file: new File([Uint8Array.from(bytes)], name, { type: mime }) })
      } else {
        const save = isDesktop ? saveNewDesktopFile : platform.saveFile
        await save(name, mime, bytes)
        toast('已保存 Excel 核对表。')
      }
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const mass = guard === 'adopt' || guard === 'keep'
  if (pdf)
    return (
      <Suspense
        fallback={
          <Modal title="两版 PDF 对照" close={() => openPdf(false)}>
            <Spinner />
          </Modal>
        }
      >
        <ComparePdf
          initial={scope() === owner ? originals : []}
          close={() => openPdf(false)}
          onLeave={() => {
            retain([])
            base(blank)
            next(blank)
            openPdf(false)
            close()
          }}
        />
      </Suspense>
    )
  return (
    <Modal
      title="文字对照"
      close={exit}
      wide
      extra="ly-compare ly-util"
      hint={
        report
          ? '逐处决定采用修改还是保留原句。没有选过的地方在结果中沿用原稿。'
          : '两份材料只在本机读取，核对后另存为新文件。不会改动原件或请求模型。'
      }
      foot={
        report ? (
          <div className="lycm-foot">
            {view === 'result' ? (
              <TextActions text={result} name="文字核对结果" />
            ) : (
              <>
                <button
                  className="btn sm"
                  disabled={busy}
                  onClick={() => (decisions.size ? ask('edit') : change('edit'))}
                >
                  <ArrowLeft size={14} />
                  更换原文
                </button>
                <button
                  className="btn sm"
                  disabled={!rows.length || busy}
                  onClick={() => void write(false)}
                >
                  {busy ? <Spinner /> : <FileSpreadsheet size={14} />}核对表
                </button>
              </>
            )}
            <button
              className="btn primary sm"
              onClick={() => {
                show(view === 'result' ? 'diff' : 'result')
                scroll()
              }}
              disabled={busy}
            >
              {view === 'result' ? (
                <>
                  <ArrowLeft size={14} />
                  返回差异
                </>
              ) : (
                <>
                  查看结果
                  <ArrowRight size={14} />
                </>
              )}
            </button>
          </div>
        ) : (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (left.text || right.text) ask('example')
                else change('example')
              }}
            >
              试用示例
            </button>
            <button className="btn primary" disabled={busy || !left.text || !right.text} onClick={compare}>
              {busy ? <Spinner /> : <Columns2 size={15} />}开始对照
            </button>
          </>
        )
      }
    >
      <div className="form-stack" ref={top}>
        {errorCaption(issue)}
        {!report ? (
          <>
            <div className="row">
              <button
                className="btn sm"
                disabled={busy}
                onClick={() => openPdf(true)}
                title="按原页核对文字、图片与增删页"
              >
                <Columns2 size={15} />
                两版 PDF 对照
              </button>
            </div>
            <div className="lycm-inputs">
              <Source
                label="原稿"
                item={left}
                patch={(v) => {
                  base(v)
                  retain(([, b]) => [undefined, b])
                }}
                load={(f) => void load(f, base)}
                busy={busy}
              />
              <button
                className="btn sm"
                aria-label="交换两份材料"
                disabled={busy}
                onClick={() => {
                  base(right)
                  next(left)
                  retain(([a, b]) => [b, a])
                }}
              >
                <ArrowDownUp size={14} />
              </button>
              <Source
                label="修改稿"
                item={right}
                patch={(v) => {
                  next(v)
                  retain(([a]) => [a, undefined])
                }}
                load={(f) => void load(f, next)}
                busy={busy}
              />
            </div>
            <p className="footnote">
              每侧最多 12 万字符。可读 UTF-8 文本、DOCX、PPTX、XLSX 和文字型
              PDF。只比较提取出的文字，图片、版式、批注和公式等内容可能缺失。换行统一为
              LF。文字识别结果请先回看原图。
            </p>
          </>
        ) : (
          <>
            <div className="lycm-summary">
              <b>{rows.length} 处改动</b>
              <span>采用 {counts.adopt}</span>
              <span>保留 {counts.keep}</span>
              <span>待核对 {counts.pending}</span>
            </div>
            {view === 'result' ? (
              <>
                <Field
                  label="组合后的正文"
                  hint="只替换已采用的片段，未选择的改动沿用原句。可复制、另存，或转成一份新文稿。"
                >
                  <textarea rows={13} value={result} readOnly aria-label="组合后的正文" />
                </Field>
                <small>
                  共 {result.length.toLocaleString()} 个字符。提交对话只生成仅本机草稿，最多 3
                  万字符。另存和接力的清单包含两版所有改动与选择。
                </small>
                {!!rows.length && (
                  <div className="row wrap">
                    <button className="btn sm" disabled={busy} onClick={() => void write(false)}>
                      <FileSpreadsheet size={15} />
                      保存核对表
                    </button>
                    {platform.kind !== 'browser' && (
                      <button className="btn sm" disabled={busy} onClick={() => void write(true)}>
                        <Send size={15} />
                        发送核对表到设备
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : !rows.length ? (
              <div className="lycm-empty">
                <Check size={21} />
                两份提取的文字相同。
              </div>
            ) : (
              <>
                <div className="lycm-controls">
                  <div className="search-box">
                    <Search size={15} />
                    <input
                      type="search"
                      aria-label="查找两版改动"
                      value={term}
                      placeholder="查找原句或改动"
                      onChange={(e) => {
                        search(e.target.value)
                        move(0)
                      }}
                    />
                  </div>
                  <select
                    className="input"
                    aria-label="筛选改动"
                    value={filter}
                    onChange={(e) => {
                      pick(e.target.value as Slice)
                      move(0)
                    }}
                  >
                    {(Object.keys(filters) as Slice[]).map((key) => (
                      <option value={key} key={key}>
                        {filters[key]} · {counts[key]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="lycm-controls">
                  <span>符合 {filtered.length} 处</span>
                  <button className="text-btn" disabled={!pending.length} onClick={() => ask('adopt')}>
                    采用未核项
                  </button>
                  <button className="text-btn" disabled={!pending.length} onClick={() => ask('keep')}>
                    保留未核项
                  </button>
                  <button className="text-btn" disabled={!decisions.size} onClick={() => ask('reset')}>
                    重置
                  </button>
                </div>
                <small>
                  数字、单位和条件按关键词提示，不能代替事实核对。相邻增删有时会合成一处。Excel
                  核对表含两版全部变更片段和选择，未经加密。
                </small>
                {filtered.slice(index * per, (index + 1) * per).map((r) => {
                  const choice = decisions.get(r.position)
                  const context = place(report, r)
                  const n = r.position + 1
                  return (
                    <article key={n} className="lycm-change" data-choice={choice}>
                      <header>
                        <b>改动 {n}</b>
                        {r.tags.map((t) => (
                          <span key={t} data-tag={t}>
                            {kinds[t]}
                          </span>
                        ))}
                        <small>{choice ? filters[choice] : '待核对'}</small>
                      </header>
                      <Words row={r} />
                      <div className="lycm-actions">
                        <details>
                          <summary>
                            原稿上下文
                            <ChevronDown size={14} />
                          </summary>
                          <p>
                            {context.left}
                            <strong>{r.before || '〔新增位置〕'}</strong>
                            {context.right}
                          </p>
                        </details>
                        <div className="row wrap">
                          <button
                            className="btn sm"
                            aria-label={'保留原句 ' + n}
                            aria-pressed={choice === 'keep'}
                            onClick={() => apply([r], choice === 'keep' ? undefined : 'keep')}
                          >
                            保留原句
                          </button>
                          <button
                            className="btn sm"
                            aria-label={'采用修改 ' + n}
                            aria-pressed={choice === 'adopt'}
                            onClick={() => apply([r], choice === 'adopt' ? undefined : 'adopt')}
                          >
                            采用修改
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })}
                {pages > 1 && (
                  <div className="row spread">
                    <button
                      className="btn sm"
                      disabled={index === 0}
                      onClick={() => {
                        move(index - 1)
                        scroll()
                      }}
                    >
                      上一页
                    </button>
                    <select
                      className="input"
                      aria-label="核对页码"
                      value={index}
                      onChange={(e) => {
                        move(+e.target.value)
                        scroll()
                      }}
                    >
                      {Array.from({ length: pages }, (_, i) => (
                        <option key={i} value={i}>
                          {i + 1} / {pages}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn sm"
                      disabled={index + 1 >= pages}
                      onClick={() => {
                        move(index + 1)
                        scroll()
                      }}
                    >
                      下一页
                    </button>
                  </div>
                )}
                {!filtered.length && (
                  <button
                    className="text-btn"
                    onClick={() => {
                      move(0)
                      search('')
                      pick('all')
                    }}
                  >
                    查看全部改动
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
      {guard && (
        <Confirm
          title={
            mass
              ? '处理筛选内的未核项？'
              : guard === 'close'
                ? '结束本次对照？'
                : guard === 'reset'
                  ? '重置全部选择？'
                  : guard === 'example'
                    ? '切换到模拟材料？'
                    : '返回编辑原文？'
          }
          close={() => ask(undefined)}
          action={mass ? '确认处理' : '确定'}
          confirm={() => change(guard)}
        >
          {mass
            ? '将对符合筛选条件的 ' +
              pending.length +
              ' 处未核项统一' +
              (guard === 'keep' ? '保留原句' : '采用修改') +
              '，包含其他分页。已核对项不变。'
            : guard === 'close' || guard === 'example'
              ? '当前窗口里的文字和选择没有自动保存。设备上的原件不变。'
              : '会清空当前对照的选择，保留左右两份文字。'}
        </Confirm>
      )}
    </Modal>
  )
}
