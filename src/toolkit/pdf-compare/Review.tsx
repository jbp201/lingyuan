import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ListFilter,
  MessageSquare,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { Confirm, Modal } from '../../ui/primitives'
import { useMedia } from '../../ui/media'
import { align } from './align'
import { Export, Pair } from './Dialogs'
import {
  countBy,
  description,
  mismatch,
  short,
  pageSize,
  label,
  type Entry,
  type Job,
  type Marks,
  type Review as Mark,
  type Rule,
} from './model'
import { caution } from './report'
import View, { type Mode } from './View'

const choices = {
  relevant: '先看变化',
  edit: '有变化',
  pages: '增删页',
  numeric: '数字或条件',
  picture: '画面有变',
  scan: '缺提取文字',
  doubtful: '配对待核',
  unknown: '读取受限',
  todo: '尚未核对',
  done: '已核对',
  all: '全部页',
}
type Filter = keyof typeof choices
type Panel = 'menu' | 'note' | 'pair' | 'save' | 'back' | 'exit' | 'scope'
function match(k: Filter, e: Entry, marks: Marks) {
  switch (k) {
    case 'relevant':
      return mismatch(e)
    case 'edit':
      return e.shape === 'edit'
    case 'pages':
      return e.shape === 'insert' || e.shape === 'delete'
    case 'numeric':
      return e.tags.includes('number') || e.tags.includes('meaning')
    case 'picture':
      return e.visible === 'different'
    case 'scan':
      return e.noText
    case 'doubtful':
      return e.uncertain
    case 'unknown':
      return !!e.issues.length
    case 'todo':
      return !marks.get(e.key)?.checked
    case 'done':
      return !!marks.get(e.key)?.checked
    default:
      return true
  }
}
function Numbers({ entry }: { entry: Entry }) {
  return (
    <span className="lypc-numbers">
      <small>旧</small> {label(entry.a?.n)} <i>→</i> <small>新</small> {label(entry.b?.n)}
    </span>
  )
}
function cues(job: Job) {
  const result = new Map<NonNullable<Entry['a']>, string>()
  for (const version of [job.old, job.next]) {
    const counts = new Map<string, number>()
    const candidates = version.pages.map((p) =>
      p.text
        .split(/\n+/u, 6)
        .map((s) => s.trim())
        .filter(Boolean),
    )
    for (const lines of candidates)
      for (const line of new Set(lines.slice(0, 2))) counts.set(line, (counts.get(line) || 0) + 1)
    version.pages.forEach((p, i) => {
      const lines = candidates[i]
      const title =
        lines.find((s) => (counts.get(s) || 0) < Math.max(2, version.pages.length / 2)) ?? lines[0]
      result.set(p, short(title || '请查看画面', 43))
    })
  }
  return result
}
function Note({
  entry,
  mark,
  close,
  save,
}: {
  entry: Entry
  mark: Mark
  close: () => void
  save: (mark: Mark) => void
}) {
  const [note, write] = useState(mark.note ?? '')
  const [checked, markRead] = useState(!!mark.checked)
  return (
    <Modal
      title="复核备注"
      close={close}
      extra="lypc"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            onClick={() => {
              save({ note: note.trim(), checked })
              close()
            }}
          >
            保存备注
          </button>
        </>
      }
    >
      <div className="form-stack">
        <Numbers entry={entry} />
        <textarea
          className="input"
          rows={5}
          aria-label="本页备注"
          value={note}
          maxLength={440}
          onChange={(e) => write(e.target.value)}
          placeholder="写下需要确认的数字、图示或处理意见"
        />
        <label className="lypc-check">
          <input type="checkbox" checked={checked} onChange={(e) => markRead(e.target.checked)} />
          标为已核
        </label>
        <small>只保留在本次对照，导出时可以单独勾选。关闭对照或更换原件后清空。</small>
      </div>
    </Modal>
  )
}
export default function Review({
  owner,
  job,
  back,
  exit,
}: {
  owner: string
  job: Job
  back: () => void
  exit: () => void
}) {
  const mobile = useMedia('(max-width:760px)')
  const [rules, setRules] = useState<Rule[]>([])
  const [rows, setRows] = useState(() => align(job.data))
  const [key, go] = useState('')
  const [marks, store] = useState<Marks>(new Map())
  const [panel, show] = useState<Panel>()
  const [mode, setMode] = useState<Mode>('both')
  const [filter, choose] = useState<Filter>(() => (rows.some(mismatch) ? 'relevant' : 'all'))
  const [keyword, search] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const stay = useRef(false)
  const close = () => show(undefined)
  const stats = useMemo(() => countBy(rows), [rows])
  const labels = useMemo(() => cues(job), [job])
  const reviewed = rows.filter((r) => marks.get(r.key)?.checked).length
  const counts = useMemo(
    () =>
      (Object.keys(choices) as Filter[]).map(
        (id) => [id, rows.filter((e) => match(id, e, marks)).length] as const,
      ),
    [rows, marks],
  )
  const visible = useMemo(() => {
    const q = keyword.trim().toLocaleLowerCase()
    return rows.filter(
      (e) =>
        match(filter, e, marks) &&
        (!q ||
          [e.a, e.b].some((p) => !!p && (String(p.n) === q || p.text.toLocaleLowerCase().includes(q))) ||
          marks.get(e.key)?.note?.toLocaleLowerCase().includes(q)),
    )
  }, [keyword, rows, filter, marks])
  const cursor = Math.max(
    0,
    visible.findIndex((r) => r.key === key),
  )
  const active = visible[cursor]
  useEffect(() => {
    if (!mobile && panel === 'menu') show(undefined)
  }, [panel, mobile])
  const mark = (active && marks.get(active.key)) || {}
  const canBack = cursor > 0,
    canNext = cursor + 1 < visible.length
  const toggle = (next: Mark) => {
    if (!active) return
    if ((filter === 'todo' && next.checked) || (filter === 'done' && !next.checked))
      go((visible[cursor + 1] ?? visible[cursor - 1])?.key ?? '')
    const updated = new Map(marks)
    if (next.note || next.checked) updated.set(active.key, next)
    else updated.delete(active.key)
    store(updated)
  }
  const reset = () => {
    search('')
    choose('all')
    go('')
  }
  function amend(next: Rule[], focus?: Rule) {
    const entries = align(job.data, next)
    const target = focus
      ? entries.find((e) => e.a?.n === focus.a && e.b?.n === focus.b)
      : entries.find((e) => (active?.a && e.a === active.a) || (active?.b && e.b === active.b))
    reset()
    setRules(next)
    setRows(entries)
    go(target?.key ?? '')
  }
  useEffect(() => {
    if (!active || stay.current) {
      stay.current = false
      return
    }
    const element = list.current?.querySelector<HTMLElement>('[aria-current=true]')
    element?.scrollIntoView({ block: 'nearest' })
  }, [active, panel, mobile])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        panel ||
        !active ||
        event.defaultPrevented ||
        event.isComposing ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        event.shiftKey ||
        (event.target instanceof HTMLElement &&
          event.target.matches('input,textarea,select,[contenteditable]'))
      )
        return
      if (event.key === 'PageUp' && canBack) go(visible[cursor - 1].key)
      else if (event.key === 'PageDown' && canNext) go(visible[cursor + 1].key)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [panel, visible, cursor, active])
  const controls = (
    <div className="lypc-list" ref={list}>
      <div className="lypc-filters">
        <select
          className="input"
          aria-label="筛选对照页"
          value={filter}
          onChange={(e) => {
            choose(e.target.value as Filter)
            go('')
          }}
        >
          {counts.map(([id, n]) => (
            <option key={id} value={id}>
              {choices[id]} · {n}
            </option>
          ))}
        </select>
        <label>
          <Search size={15} />
          <input
            type="search"
            aria-label="查找页码、提取文字或备注"
            className="input"
            placeholder="页码、提取文字或备注"
            maxLength={140}
            value={keyword}
            onChange={(e) => {
              search(e.target.value)
              go('')
            }}
          />
        </label>
      </div>
      <div className="lypc-results">
        {visible.map((entry) => {
          const prior = marks.get(entry.key)
          return (
            <button
              key={entry.key}
              data-kind={entry.shape}
              aria-current={entry === active}
              onClick={() => {
                stay.current = !mobile && entry !== active
                go(entry.key)
                close()
              }}
            >
              <span className="lypc-line">
                <Numbers entry={entry} />
                {prior?.checked && <Check aria-label="已核对" size={16} />}
              </span>
              <strong>{description(entry)}</strong>
              <small>
                {prior?.note ? '备注 · ' + short(prior.note, 33) : labels.get((entry.b ?? entry.a)!)}
              </small>
            </button>
          )
        })}
        {!visible.length && (
          <button className="text-btn" onClick={reset}>
            无符合项，查看全部页
          </button>
        )}
      </div>
    </div>
  )
  const title = short(job.old.name, 130) + ' → ' + short(job.next.name, 130)
  return (
    <Modal
      title="两版 PDF 对照"
      wide
      extra="lypc lypc-desk"
      close={() => show('exit')}
      foot={
        <div className="lypc-footer">
          <button className="btn sm" onClick={() => show('back')}>
            <ArrowLeft size={14} />
            换文件
          </button>
          <small>
            已核 {reviewed} / {rows.length} 项
          </small>
          <button className="btn sm" aria-label="校正配对" disabled={!active} onClick={() => show('pair')}>
            <SlidersHorizontal size={14} />
            校正配对{rules.length ? ' ' + rules.length : ''}
          </button>
          <button className="btn primary sm" onClick={() => show('save')}>
            <Download size={14} />
            导出摘要
          </button>
        </div>
      }
    >
      <div className="lypc-main">
        <header className="lypc-summary">
          <button className="lypc-names" onClick={() => show('scope')} title={title}>
            <span>{title}</span>
            <small>查看范围与说明</small>
          </button>
          <div>
            <span>
              变化 <b>{stats.edit}</b>
            </span>
            <span className="lypc-new">
              新增 <b>{stats.insert}</b>
            </span>
            <span className="lypc-old">
              删去 <b>{stats.delete}</b>
            </span>
            {!!stats.unclear && <span>未判定 {stats.unclear}</span>}
            <button className="text-btn" onClick={() => show('scope')}>
              {mobile ? '详情' : '未见差异 ' + stats.same}
            </button>
          </div>
        </header>
        {!mobile && controls}
        <main className="lypc-body">
          <div className="lypc-pagebar">
            {mobile ? (
              <button className="text-btn" aria-label="展开对照清单" onClick={() => show('menu')}>
                <ListFilter size={15} />
                清单
              </button>
            ) : (
              <span>{active ? cursor + 1 + ' / ' + visible.length : '无符合项'}</span>
            )}
            <div className="lypc-arrows">
              <button
                className="lypc-icon"
                aria-label="上一项"
                disabled={!canBack}
                onClick={() => go(visible[cursor - 1].key)}
              >
                <ChevronLeft size={17} />
              </button>
              {active ? <Numbers entry={active} /> : <span>无符合项</span>}
              <button
                className="lypc-icon"
                aria-label="下一项"
                disabled={!canNext}
                onClick={() => go(visible[cursor + 1].key)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
            {mobile ? (
              <small>{active ? cursor + 1 + ' / ' + visible.length : '0'}</small>
            ) : (
              <small>{choices[filter]}</small>
            )}
          </div>
          {active ? (
            <>
              <View key={active.key} job={job} entry={active} choice={mode} change={setMode} />
              <section className="lypc-decision">
                <div className="lypc-line">
                  <button
                    className="lypc-kind"
                    data-alert={active.uncertain || !!active.issues.length}
                    onClick={() => show('scope')}
                  >
                    {description(active)}
                  </button>
                  <button className="text-btn" onClick={() => show('note')}>
                    <MessageSquare size={14} />
                    {mark.note ? '改备注' : '备注'}
                  </button>
                  <label className="lypc-check">
                    <input
                      type="checkbox"
                      aria-label="标为已核"
                      checked={!!mark.checked}
                      onChange={(e) => toggle({ ...mark, checked: e.target.checked })}
                    />
                    已核
                  </label>
                </div>
                <p>
                  {active.reason}。{active.noText ? '至少一页缺少提取文字，请查画面。' : ''}
                  {active.issues.join('，')}
                  {mark.note ? '　备注 · ' + short(mark.note, 86) : ''}
                </p>
              </section>
            </>
          ) : (
            <div className="lypc-cover">
              <button className="text-btn" onClick={reset}>
                清除筛选，查看全部页
              </button>
            </div>
          )}
        </main>
      </div>
      {mobile && panel === 'menu' && (
        <Modal
          title={'对照清单 · 已核 ' + reviewed + ' / ' + rows.length}
          extra="lypc lypc-picker"
          close={close}
        >
          {controls}
        </Modal>
      )}
      {panel === 'note' && active && <Note entry={active} mark={mark} close={close} save={toggle} />}
      {panel === 'pair' && active && (
        <Pair job={job} entry={active} rules={rules} apply={amend} close={close} />
      )}
      {panel === 'save' && <Export job={job} entries={rows} marks={marks} owner={owner} close={close} />}
      {panel === 'scope' && (
        <Modal title="范围与核对说明" extra="lypc" close={close}>
          <div className="form-stack lypc-meaning">
            {[job.old, job.next].map((item, i) => (
              <section key={i}>
                <b>
                  {i ? '新版' : '旧版'} · {item.name}
                </b>
                <p>
                  共 {item.count} 页，核对第 {item.range} 页。
                </p>
              </section>
            ))}
            <p>
              未见差异 {stats.same} 项，读取受限 {rows.filter((r) => r.issues.length).length} 项，配对待核{' '}
              {rows.filter((r) => r.uncertain).length} 项。默认先看变化和待核项，切换「全部页」可逐页检查。
            </p>
            {active && (
              <section>
                <b>当前对应页</b>
                <p>
                  {active.reason}。{active.issues.join('，')}
                </p>
                {[active.a, active.b].map((p, i) => (
                  <p key={i}>
                    {i ? '新版' : '旧版'} ·{' '}
                    {p
                      ? '第 ' +
                        p.n +
                        ' 页 · ' +
                        pageSize(p, true) +
                        ' · 旋转 ' +
                        p.rotate +
                        '° · 提取 ' +
                        p.text.length +
                        ' 字符'
                      : '无对应页'}
                  </p>
                ))}
              </section>
            )}
            <p>{caution}</p>
            <p>
              列表按长边 {job.cap.edge}{' '}
              像素取样，差异图对当前两页按相同物理比例放大后按颜色差值标记。细线、印章、色差或图像解码限制可能影响结果。着色面积不代表内容修改比例。
            </p>
            <p>
              多栏、页眉页脚、文字重排与 OCR
              误差都可能改变提取文字。数字和条件是短页的关键词提示。请核对页面及实际含义。
            </p>
            <p>
              可以按 PageUp 和 PageDown 切换条目。已核和备注仅在本次对照内保留。导出后关闭对照或更换文件。
            </p>
          </div>
        </Modal>
      )}
      {(panel === 'back' || panel === 'exit') && (
        <Confirm
          title={panel === 'back' ? '返回文件选择？' : '返回文字对照？'}
          action="继续"
          close={close}
          confirm={panel === 'back' ? back : exit}
        >
          本次配对、已核标记和备注会清空。需要保留时请先导出摘要。原始文件不会改动。
        </Confirm>
      )}
    </Modal>
  )
}
