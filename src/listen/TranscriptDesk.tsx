import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Headphones,
  ListChecks,
  MessageCircle,
  MoreHorizontal,
  PenLine,
  Pin,
  PinOff,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Undo2,
} from 'lucide-react'
import { openPlan, safeError, toast, scope } from '../core/app'
import { copyText } from '../core/clipboard'
import { Confirm, IconButton, Modal, Spinner } from '../ui/primitives'
import { type Transcript, type Cue, transcriptLimits as max } from './exports/model'
import { change, report, undo, useSession, flush } from './session'
import { proposed } from './agenda'
import { changeRows, combine, cueRange, duration, emptyCue } from './edit'
import { flags } from './speech/segment'
import { field } from './exports/validate'
import Send from './Send'
import Changes from './Changes'
import CueForm, { markers } from './CueForm'
const Delivery = lazy(() => import('./exports'))
const Assistant = lazy(() => import('./Assistant'))
const Terms = lazy(() => import('./Terms'))
type Props = {
  record: Transcript
  locate?: { id: string; cue: string }
  position: number
  playable: boolean
  playing: boolean
  focus?: Cue
  play: (cue: Cue) => void
  pick: (s: string) => void
}
type View = 'all' | 'care' | 'unchecked' | 'pinned' | 'mark' | 'action' | 'verified'
const views: Record<View, string> = {
  all: '全部',
  care: '需留意',
  unchecked: '待核对',
  pinned: '重点',
  mark: '会议标记',
  action: '待办',
  verified: '已核对',
}
type Overlay =
  'edit' | 'choices' | 'delivery' | 'delete' | 'merge' | 'send' | 'batch' | 'title' | 'terms' | 'ai'
const per = 42

export default function TranscriptDesk({
  record,
  position,
  playable,
  playing,
  focus,
  play,
  pick,
  locate,
}: Props) {
  const { cues } = record
  const back = useSession((s) => !!s.back.length),
    ahead = useSession((s) => !!s.ahead.length)
  const [view, filter] = useState<View>('all')
  const [voice, person] = useState('')
  const [term, search] = useState('')
  const [selected, set] = useState<Set<string>>(new Set())
  const [page, choose] = useState(0)
  const [menu, show] = useState<Overlay>()
  const [editing, edit] = useState<Cue>()
  const [section, rename] = useState(record.title)
  const [titleError, tell] = useState('')
  const results = useRef<HTMLDivElement>(null)
  const [follow, track] = useState(true)
  const [scrollTo, locating] = useState<string>()
  const lower = term.trim().toLocaleLowerCase()
  const ready = useMemo(() => {
    const issues = new Map(cues.map((c) => [c.id, flags(c)]))
    const counts: Record<View, number> = {
      all: cues.length,
      care: 0,
      unchecked: 0,
      pinned: 0,
      mark: 0,
      action: 0,
      verified: 0,
    }
    const voices = new Set<string>()
    for (const c of cues) {
      if (c.speaker) voices.add(c.speaker)
      if (c.verified) counts.verified++
      else {
        counts.unchecked++
        if (issues.get(c.id)?.length) counts.care++
      }
      if (c.pinned) counts.pinned++
      if (c.mark) counts.mark++
      if (c.mark === 'action') counts.action++
    }
    return { issues, counts, voices: [...voices] }
  }, [cues])
  const { issues, counts, voices } = ready
  const rows = useMemo(
    () =>
      cues.filter((cue) => {
        if (view === 'care' && (cue.verified || !issues.get(cue.id)?.length)) return false
        if (view === 'unchecked' && cue.verified) return false
        if (view === 'verified' && !cue.verified) return false
        if (view === 'pinned' && !cue.pinned) return false
        if (view === 'mark' && !cue.mark) return false
        if (view === 'action' && cue.mark !== 'action') return false
        if (voice && cue.speaker !== voice) return false
        return (
          !lower ||
          [cue.text, cue.speaker, cue.note, cue.owner, cue.due].some((v) =>
            v?.toLocaleLowerCase().includes(lower),
          )
        )
      }),
    [view, cues, voice, lower, issues],
  )
  const pages = Math.ceil(rows.length / per)
  const at = Math.min(page, Math.max(0, pages - 1))
  const highlights = useMemo(() => cues.filter((c) => selected.has(c.id)), [cues, selected])
  const subset = selected.size ? highlights : rows
  const here = rows.findIndex((c) => c.start <= position && c.end > position)
  const current = here < 0 ? undefined : rows[here]
  const part = rows.slice(at * per, (at + 1) * per)
  useEffect(() => {
    if (!locate) return
    const n = cues.findIndex((c) => c.id === locate.cue)
    if (n < 0) {
      toast('原片段已移除，请在文字稿中查找原话。', 'alert')
      return
    }
    filter('all')
    person('')
    search('')
    track(false)
    choose(Math.floor(n / per))
    pick(locate.cue)
    locating(locate.cue)
  }, [locate?.id])
  useEffect(() => {
    if (!scrollTo || focus?.id !== scrollTo) return
    const selected = results.current?.querySelector<HTMLElement>('[data-focused=true] .lya-body')
    if (!selected) return
    selected.scrollIntoView({ block: 'center' })
    selected.focus({ preventScroll: true })
    locating(undefined)
  }, [scrollTo, focus, at])
  const all = !!rows.length && rows.every((c) => selected.has(c.id))
  const hide = () => show(undefined)
  const cancel = () => {
    hide()
    edit(undefined)
  }
  const neighbour = editing ? cues[cues.indexOf(editing) + 1] : undefined
  const active = editing || focus
  const ongoing = playable && playing && follow
  const jump = (n: number) => {
    track(false)
    choose(n)
    if (results.current) results.current.scrollTop = 0
  }
  useEffect(() => {
    if (!ongoing || here < 0 || menu) return
    const index = Math.floor(here / per)
    if (index !== at) {
      choose(index)
      return
    }
    const row = results.current?.querySelector<HTMLElement>('[data-current=true]')
    if (!row || !results.current) return
    const area = results.current.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    if (rect.top < area.top || rect.bottom > area.bottom) row.scrollIntoView({ block: 'nearest' })
  }, [ongoing, here, at, menu])
  useEffect(() => {
    if (voice && !voices.includes(voice)) person('')
  }, [voice, voices])
  const patch = (cue: Cue, values: Partial<Cue>) => {
    change({ ...record, cues: cues.map((c) => (c.id === cue.id ? { ...c, ...values } : c)) })
  }
  const open = (cue: Cue, overlay: Overlay) => {
    pick(cue.id)
    edit(cue)
    show(overlay)
  }
  const create = () => {
    let begin = playable ? position : cues.at(-1)?.end || 0
    if (record.mediaName && begin >= record.duration) begin = Math.max(0, record.duration - 3000)
    const end = Math.min(max.duration, record.mediaName ? record.duration : max.duration, begin + 5000)
    edit(emptyCue(begin, end))
    show('edit')
  }
  const marked = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    set(next)
  }
  const take = (next: Transcript, id: string) => {
    change(next)
    pick(id)
    cancel()
  }
  const clear = () => {
    filter('all')
    person('')
    search('')
    choose(0)
  }
  const plan = async () => {
    if (!editing) return
    const owner = scope()
    const { task } = proposed(record, editing)
    try {
      await flush()
      if (owner !== scope()) return
      cancel()
      openPlan({ title: task.title, text: task.details, date: task.start, recording: task.recording })
    } catch (error) {
      report(error)
    }
  }
  const keys = highlights.map((c) => c.id)
  const rangeKeys = selected.size || subset.length !== cues.length ? subset.map((c) => c.id) : []
  return (
    <section className="lya-texts">
      <div className="lya-actions">
        <div>
          <button
            className="lya-title-button"
            title="修改文字稿标题"
            aria-label="修改文字稿标题"
            onClick={() => {
              rename(record.title)
              tell('')
              show('title')
            }}
          >
            <span>{record.title}</span>
            <PenLine size={13} />
          </button>
          <small>
            {cues.length} 段 · 已核对 {counts.verified} · 需留意 {counts.care}
          </small>
        </div>
        <div className="lya-right-group">
          <IconButton
            label="撤销文字稿修改"
            icon={Undo2}
            size={16}
            disabled={!back}
            onClick={() => undo()}
          />
          <IconButton
            label="重做文字稿修改"
            icon={Redo2}
            size={16}
            disabled={!ahead}
            onClick={() => undo(true)}
          />
          <button className="btn sm" disabled={!subset.length} onClick={() => show('send')}>
            <MessageCircle size={15} />
            用摘录
          </button>
          <button className="btn sm primary" disabled={!subset.length} onClick={() => show('delivery')}>
            <FileDown size={15} />
            导出
          </button>
        </div>
      </div>
      <div className="lya-tools">
        <div className="search-box">
          <Search size={15} />
          <input
            aria-label="搜索文字稿"
            placeholder="查找片段、备注或发言人"
            type="search"
            value={term}
            onChange={(e) => {
              search(e.target.value)
              choose(0)
            }}
          />
        </div>
        {!!voices.length && (
          <select
            aria-label="按发言人筛选"
            value={voice}
            onChange={(e) => {
              person(e.target.value)
              choose(0)
            }}
          >
            <option value="">全部发言人</option>
            {voices.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        )}
        <button className="text-btn" onClick={create} disabled={cues.length >= max.cues}>
          <Plus size={15} />
          加一段
        </button>
      </div>
      <div className="lya-tags lya-filter" role="group" aria-label="按片段筛选">
        {(Object.keys(views) as View[]).map((k) => (
          <button
            key={k}
            onClick={() => {
              filter(k)
              choose(0)
            }}
            aria-pressed={view === k}
          >
            {views[k]} <span>{counts[k]}</span>
          </button>
        ))}
      </div>
      <div className="lya-select">
        <label>
          <input
            type="checkbox"
            checked={all}
            disabled={!rows.length}
            aria-label="选中筛选结果"
            onChange={() => {
              const next = new Set(selected)
              for (const row of rows)
                if (all) next.delete(row.id)
                else next.add(row.id)
              set(next)
            }}
          />
          {keys.length ? '已选 ' + keys.length + ' 段' : '选中 ' + rows.length + ' 段'}
        </label>
        {!!selected.size && (
          <button className="text-btn" onClick={() => set(new Set())}>
            清空
          </button>
        )}
        <button className="text-btn" onClick={() => show('batch')} disabled={!subset.length}>
          <ListChecks size={15} />
          批量校对
        </button>
        <button type="button" className="text-btn" onClick={() => show('terms')} disabled={!subset.length}>
          常用词
        </button>
        <button type="button" className="text-btn" onClick={() => show('ai')} disabled={!subset.length}>
          <Sparkles size={15} />
          智能校对
        </button>
        {playable && (
          <button className="text-btn lya-follow" onClick={() => track(!follow)} aria-pressed={follow}>
            跟随播放
          </button>
        )}
      </div>
      {keys.length > 0 && highlights.some((c) => !rows.includes(c)) && (
        <p className="lya-notice">筛选后隐藏的选择仍会保留。发送或导出前请核对范围。</p>
      )}
      <div
        className="lya-results"
        ref={results}
        onWheel={() => track(false)}
        onTouchMove={() => track(false)}
      >
        {!part.length && (
          <div className="lya-blank">
            <b>{cues.length ? '没有符合条件的片段' : '从第一段开始记录'}</b>
            <button className="text-btn" onClick={cues.length ? clear : create}>
              {cues.length ? '查看全部' : '添加文字片段'}
            </button>
          </div>
        )}
        {part.map((cue, i) => {
          const reasons = issues.get(cue.id)!
          const n = at * per + i + 1
          return (
            <article
              key={cue.id}
              className="lya-cue"
              data-current={playable && current === cue}
              data-focused={active?.id === cue.id}
              data-marked={selected.has(cue.id)}
            >
              <input
                type="checkbox"
                aria-label={'选择片段 ' + n}
                checked={selected.has(cue.id)}
                onChange={() => marked(cue.id)}
              />
              <div className="lya-cue-main">
                <div className="lya-meta">
                  <button
                    className="lya-time"
                    title={cueRange(cue)}
                    disabled={!playable}
                    aria-label={'回听片段 ' + n}
                    onClick={() => play(cue)}
                  >
                    {playable && <Headphones size={13} />}
                    {duration(cue.start)}
                  </button>
                  {cue.speaker && <b>{cue.speaker}</b>}
                  {cue.mark && <span data-type={cue.mark}>{markers[cue.mark]}</span>}
                  {cue.pinned && <Pin size={13} />}
                  {!cue.verified && !!reasons.length && (
                    <span className="lya-attention">{reasons.join('、')}</span>
                  )}
                  {cue.verified && (
                    <span className="lya-verified">
                      <Check size={13} />
                      已核
                    </span>
                  )}
                </div>
                <button
                  className="lya-body"
                  onClick={() => open(cue, 'edit')}
                  aria-label={'编辑片段 ' + n}
                  aria-description={cue.text || '没有文字，点此补充'}
                >
                  {cue.text || '（没有文字，点此补充）'}
                </button>
                {(cue.owner || cue.due) && (
                  <p className="lya-person">{[cue.owner, cue.due].filter(Boolean).join(' · ')}</p>
                )}
                {cue.note && <small className="lya-note">{cue.note}</small>}
              </div>
              <div className="lya-controls">
                <IconButton
                  label={cue.verified ? '改为待核对' : '标为已核对'}
                  icon={CheckCircle2}
                  size={16}
                  active={!!cue.verified}
                  onClick={() => patch(cue, { verified: !cue.verified })}
                />
                <IconButton
                  label={'片段 ' + n + ' 的操作'}
                  icon={MoreHorizontal}
                  size={17}
                  onClick={() => open(cue, 'choices')}
                />
              </div>
            </article>
          )
        })}
      </div>
      {pages > 1 && (
        <div className="lya-pager">
          <IconButton icon={ChevronLeft} label="上一页片段" onClick={() => jump(at - 1)} disabled={!at} />
          <select aria-label="文字稿页码" value={at} onChange={(e) => jump(Number(e.target.value))}>
            {Array.from({ length: pages }, (_, i) => (
              <option key={i} value={i}>
                {i + 1} / {pages}
              </option>
            ))}
          </select>
          <IconButton
            icon={ChevronRight}
            label="下一页片段"
            onClick={() => jump(at + 1)}
            disabled={at >= pages - 1}
          />
        </div>
      )}
      {menu === 'title' && (
        <Modal
          title="文字稿标题"
          small
          close={cancel}
          foot={
            <button
              className="btn primary"
              disabled={!section.trim()}
              onClick={() => {
                try {
                  change({ ...record, title: field(section.trim(), max.title, '标题') })
                  cancel()
                } catch (e) {
                  tell(safeError(e))
                }
              }}
            >
              确认标题
            </button>
          }
        >
          <input
            className="input"
            aria-label="文字稿标题"
            value={section}
            onChange={(e) => {
              rename(e.target.value)
              tell('')
            }}
            maxLength={max.title}
          />
          {titleError && (
            <p className="alert-panel" role="alert">
              {titleError}
            </p>
          )}
        </Modal>
      )}
      {menu === 'choices' && editing && (
        <Modal
          title={'片段 · ' + duration(editing.start)}
          hint={editing.text.slice(0, 100)}
          close={cancel}
          small
        >
          <div className="lya-choices">
            <button onClick={() => show('edit')}>编辑与拆分</button>
            <button
              onClick={() => {
                patch(editing, { pinned: !editing.pinned })
                cancel()
              }}
            >
              {editing.pinned ? <PinOff size={15} /> : <Pin size={15} />}
              {editing.pinned ? '取消重点' : '标记重点'}
            </button>
            <button disabled={!neighbour} onClick={() => show('merge')}>
              与下一段合并
            </button>
            <button disabled={!editing.text.trim()} onClick={plan}>
              拟一条日程待办
            </button>
            <button
              onClick={() =>
                void copyText('[' + duration(editing.start) + '] ' + editing.text)
                  .then(() => {
                    toast('已复制带时间的文字。')
                    cancel()
                  })
                  .catch(report)
              }
            >
              复制带时间的文字
            </button>
            <button className="lya-remove" onClick={() => show('delete')}>
              删除片段
            </button>
          </div>
        </Modal>
      )}
      {menu === 'merge' && editing && neighbour && (
        <Confirm
          title="合并相邻两段？"
          action="合并"
          close={cancel}
          confirm={() => {
            try {
              take(combine(record, editing, neighbour), editing.id)
            } catch (e) {
              throw Error(safeError(e))
            }
          }}
        >
          两段会重新标为待核对。下一段文字为「{neighbour.text.slice(0, 88)}」。
        </Confirm>
      )}
      {menu === 'delete' && editing && (
        <Confirm
          title="删除这段文字？"
          action="删除片段"
          danger
          close={cancel}
          confirm={() => {
            change(
              changeRows(
                record,
                cues.filter((c) => c.id !== editing.id),
              ),
            )
            cancel()
          }}
        >
          删除该片段的文字、标记和备注。录音保持不变，在本次编辑中可以撤销。
        </Confirm>
      )}
      {menu === 'edit' && editing && (
        <CueForm
          item={editing}
          record={record}
          isNew={!cues.includes(editing)}
          current={playable ? position : undefined}
          playing={playing}
          play={play}
          close={cancel}
          done={take}
        />
      )}
      {menu === 'delivery' && (
        <Suspense fallback={<Spinner />}>
          <Delivery record={record} selected={rangeKeys} close={cancel} />
        </Suspense>
      )}
      {menu === 'batch' && (
        <Changes record={record} keys={rangeKeys} initial={term} close={cancel} done={change} />
      )}
      {menu === 'send' && <Send record={record} rows={subset} close={cancel} />}
      {menu === 'ai' && (
        <Suspense fallback={<Spinner />}>
          <Assistant
            record={record}
            rows={subset}
            play={playable ? play : undefined}
            done={change}
            close={cancel}
          />
        </Suspense>
      )}
      {menu === 'terms' && (
        <Suspense fallback={<Spinner />}>
          <Terms
            record={record}
            rows={subset}
            play={playable ? play : undefined}
            close={cancel}
            done={change}
          />
        </Suspense>
      )}
    </section>
  )
}
