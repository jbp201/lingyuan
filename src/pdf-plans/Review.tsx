import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileStack,
  PencilLine,
  RotateCw,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import { useMedia } from '../ui/media'
import { copyText } from '../core/clipboard'
import { Preview, Previewer } from '../assemble/preview'
import { fileStem, type Sheet, type Source } from '../assemble/pages'
import { asRanges } from '../scan/ranges'
import {
  describePart,
  expression,
  firstDifference,
  manifest,
  maxExpression,
  riskCheck,
  type Plan,
} from './plan'
import { localPlan } from './local'
import { ReceiptInfo } from './Consent'
import type { Proposal } from './retain'
import '../assemble/assemble.css'

export function PartPicker({
  plan,
  index,
  select,
}: {
  plan: Plan
  index: number
  select: (n: number) => void
}) {
  if (plan.parts.length === 1) return null
  return (
    <div className="pdpl-part-switch">
      <IconButton
        label="上一份"
        icon={ChevronLeft}
        onClick={() => select(index - 1)}
        disabled={index <= 0}
      />
      <select
        className="pdpl-field"
        value={index}
        aria-label="选择一份结果"
        onChange={(e) => select(Number(e.target.value))}
      >
        {plan.parts.map((part, i) => (
          <option key={i} value={i}>
            第 {i + 1} / {plan.parts.length} 份 · {part.length} 页
          </option>
        ))}
      </select>
      <IconButton
        label="下一份"
        icon={ChevronRight}
        onClick={() => select(index + 1)}
        disabled={index >= plan.parts.length - 1}
      />
    </div>
  )
}

export function PageZoom({
  pages,
  sources,
  initial = 0,
  rendered,
  close,
}: {
  pages: Sheet[]
  sources: Source[]
  initial?: number
  rendered?: Source
  close: () => void
}) {
  const [viewer] = useState(() => new Previewer())
  const [index, setIndex] = useState(initial)
  const [zoom, enlarge] = useState(false)
  const original = pages[index]
  const source = sources.find((s) => s.id === original.source)!
  const page = useMemo(
    () => (rendered ? { id: 'output:' + index, source: rendered.id, n: index + 1, turn: 0 } : original),
    [original, rendered, index],
  )
  useEffect(
    () => () => {
      void viewer.clear()
    },
    [viewer],
  )
  useEffect(() => {
    const arrows = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'ArrowLeft' && index > 0) setIndex(index - 1)
      if (e.key === 'ArrowRight' && index + 1 < pages.length) setIndex(index + 1)
    }
    window.addEventListener('keydown', arrows)
    return () => window.removeEventListener('keydown', arrows)
  }, [index, pages.length])
  return (
    <Modal
      title={(rendered ? '成品' : '计划') + ' · 第 ' + (index + 1) + ' / ' + pages.length + ' 页'}
      close={close}
      wide
      extra="pdpl-modal lyasm-modal lyasm-enlarged"
      foot={
        <>
          <IconButton
            label={zoom ? '适合窗口' : '放大预览'}
            icon={zoom ? ZoomOut : ZoomIn}
            onClick={() => enlarge(!zoom)}
          />
          <button className="btn" disabled={!index} onClick={() => setIndex(index - 1)}>
            <ArrowLeft size={15} />
            上一页
          </button>
          <button className="btn" disabled={index + 1 >= pages.length} onClick={() => setIndex(index + 1)}>
            下一页
            <ArrowRight size={15} />
          </button>
        </>
      }
    >
      <p className="lyasm-caption">
        {original.source} · 原第 {original.n} 页 ·{' '}
        {original.turn ? '顺时针转 ' + original.turn + '°' : '保持原方向'} · {source.file.name}
      </p>
      <div className="lyasm-big" data-zoom={zoom} key={page.id}>
        <Preview renderer={viewer} source={rendered ?? source} page={page} large />
      </div>
    </Modal>
  )
}

function SheetStrip({ pages, sources }: { pages: Sheet[]; sources: Source[] }) {
  const perPage = useMedia('(max-width:405px)') ? 4 : 8
  const [viewer] = useState(() => new Previewer())
  const [offset, move] = useState(0)
  const [zoom, setZoom] = useState<number>()
  useEffect(
    () => () => {
      void viewer.clear()
    },
    [viewer],
  )
  return (
    <>
      <div className="pdpl-thumbnails">
        {pages.slice(offset, offset + perPage).map((page, i) => {
          const source = sources.find((s) => s.id === page.source)!
          const label =
            '第 ' +
            (offset + i + 1) +
            ' 页，来自 ' +
            page.source +
            ' 原第 ' +
            page.n +
            ' 页' +
            (page.turn ? '，顺时针转 ' + page.turn + ' 度' : '')
          return (
            <button
              className="pdpl-thumb"
              key={page.id}
              aria-label={label}
              title={label}
              onClick={() => setZoom(offset + i)}
            >
              <span className="pdpl-number">{offset + i + 1}</span>
              <Preview renderer={viewer} source={source} page={page} />
              <span className="pdpl-thumb-meta">
                <b>
                  {page.source} · {page.n}
                </b>
                {!!page.turn && (
                  <span>
                    <RotateCw size={12} />
                    {page.turn}°
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      {pages.length > perPage && (
        <div className="pdpl-pagination">
          <IconButton
            label="上一组页面"
            icon={ArrowLeft}
            disabled={offset === 0}
            onClick={() => move(Math.max(0, offset - perPage))}
          />
          <span>
            第 {offset + 1}–{Math.min(offset + perPage, pages.length)} 页 / {pages.length} 页
          </span>
          <IconButton
            label="下一组页面"
            icon={ArrowRight}
            disabled={offset + perPage >= pages.length}
            onClick={() => move(offset + perPage)}
          />
        </div>
      )}
      {zoom !== undefined && (
        <PageZoom pages={pages} sources={sources} initial={zoom} close={() => setZoom(undefined)} />
      )}
    </>
  )
}

function Coverage({ proposal }: { proposal: Proposal }) {
  const { sources, plan } = proposal
  const included = useMemo(() => new Set(plan.parts.flat().map((p) => p.id)), [plan])
  return (
    <details className="pdpl-help">
      <summary>原件与未选页面 · {sources.length} 份原件</summary>
      {sources.map((source) => {
        const missing = Array.from({ length: source.count }, (_, i) => i + 1).filter(
          (n) => !included.has(source.id + ':' + n),
        )
        return (
          <div className="pdpl-source-detail" key={source.id}>
            <b>
              {source.id} · {source.file.name}
            </b>
            <p>
              {source.count} 页 ·{' '}
              {missing.length === source.count
                ? '整份未选'
                : missing.length
                  ? '未选第 ' + asRanges(missing) + ' 页'
                  : '全部选入'}
            </p>
          </div>
        )
      })}
    </details>
  )
}
export function OrderList({
  plan,
  select,
  expanded = false,
}: {
  plan: Plan
  select: (index: number) => void
  expanded?: boolean
}) {
  if (plan.parts.length === 1) return null
  return (
    <details className="pdpl-help" open={expanded}>
      <summary>查看全部 {plan.parts.length} 份的页序</summary>
      <div className="pdpl-order-list">
        {plan.parts.map((part, i) => (
          <button
            key={i}
            onClick={(e) => {
              select(i)
              const details = e.currentTarget.closest('details')
              if (details) details.open = false
            }}
          >
            <b>
              第 {i + 1} 份 · {part.length} 页
            </b>
            <span>{describePart(part)}</span>
          </button>
        ))}
      </div>
    </details>
  )
}

export function Adjust({
  proposal,
  limit,
  apply,
  close,
}: {
  proposal: Proposal
  limit: number
  apply: (plan: Plan) => void
  close: () => void
}) {
  const [value, setValue] = useState(() => expression(proposal.plan))
  const [problem, fail] = useState('')
  function submit() {
    try {
      apply(localPlan(value, manifest(proposal.sources), limit))
    } catch (e) {
      fail(e instanceof Error ? e.message : '请核对页码格式。')
    }
  }
  return (
    <Modal
      title="编辑页码副本"
      extra="pdpl-modal"
      close={close}
      hint="仅本机重新排页，可恢复初始方案。"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={submit}>
            更新预览
          </button>
        </>
      }
    >
      <p className="pdpl-hint">
        {proposal.sources.map((s) => s.id + ' 共 ' + s.count + ' 页').join(' · ')}
      </p>
      <textarea
        className="pdpl-expression"
        aria-label="编辑计划页码"
        rows={5}
        value={value}
        maxLength={maxExpression}
        onChange={(e) => {
          setValue(e.target.value)
          fail('')
        }}
      />
      <p className="pdpl-hint">
        分号连接同一份中的不同页面段，竖线另起一份。<code>A:1,3-5; B:2@90</code> 表示 A 第 1、3 至 5
        页，接上顺时针旋转 90° 的 B 第 2 页。
      </p>
      {problem && (
        <p className="pdpl-warn" role="alert">
          {problem}
        </p>
      )}
    </Modal>
  )
}

export function Review({
  proposal,
  index,
  select,
  accepted,
  accept,
  title,
  setTitle,
  adjust,
  restore,
  refine,
  limit,
  replace,
}: {
  proposal: Proposal
  index: number
  select: (n: number) => void
  accepted: boolean
  accept: (v: boolean) => void
  title: string
  setTitle: (value: string) => void
  adjust: () => void
  restore: () => void
  refine: () => void
  limit: number
  replace: (plan: Plan) => void
}) {
  const { plan, sources, receipt } = proposal
  const part = plan.parts[index]
  const { review, marked, layers } = useMemo(() => riskCheck(plan, sources), [plan, sources])
  const stem = fileStem(title)
  const [copied, report] = useState('')
  const mismatch = useMemo(() => {
    if (!receipt || proposal.edited) return
    try {
      const expected = localPlan(proposal.request, manifest(sources), limit)
      const difference = firstDifference(plan, expected)
      if (difference) return { expected, difference }
    } catch {
      // Natural-language requests outside the deterministic subset have no local comparison.
    }
  }, [proposal, sources, plan, receipt, limit])
  async function copy() {
    try {
      await copyText(expression(plan))
      report('已复制页序代码。复用时请先核对原件代号和页数。')
    } catch {
      report('复制失败，可点「编辑页码」手动选取。')
    }
  }
  return (
    <>
      <div className="pdpl-highlight">
        <div className="pdpl-heading">
          <h3>{proposal.edited ? '本机调整稿' : receipt ? '模型建议' : '本机方案'}</h3>
          <b>
            {plan.parts.length} 份 · {plan.count} 页
          </b>
        </div>
        <p className="pdpl-request">{proposal.request}</p>
        <p>
          {[
            plan.rotated ? '旋转 ' + plan.rotated + ' 页' : '方向不变',
            plan.removed ? '未选入 ' + plan.removed + ' 页' : '已选全部原页',
            plan.repeated ? '跨份复用 ' + plan.repeated + ' 页次' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {!!plan.unused.length && (
          <p className="pdpl-warn">未用到文件 {plan.unused.join('、')}，请确认是否符合要求。</p>
        )}
        {/封面|封底/.test(proposal.request) && !receipt && (
          <p className="pdpl-warn">封面按第 1 页、封底按末页处理，请核实。</p>
        )}
        {proposal.issue && <p className="pdpl-warn">{proposal.issue}</p>}
        {receipt && <ReceiptInfo receipt={receipt} />}
      </div>
      {mismatch && (
        <div className="pdpl-difference" role="alert">
          <b>模型建议与本机规则有差异</b>
          <p>{mismatch.difference}</p>
          <button className="text-btn" onClick={() => replace(mismatch.expected)}>
            改看本机规则的方案
          </button>
        </div>
      )}
      <div className="pdpl-buttons">
        <button className="text-btn" onClick={adjust}>
          <PencilLine size={14} />
          编辑页码
        </button>
        <button className="text-btn" onClick={() => void copy()}>
          <Copy size={14} />
          复制页序
        </button>
        {proposal.edited && (
          <button className="text-btn" onClick={restore}>
            <Undo2 size={15} />
            恢复原案
          </button>
        )}
        <button className="text-btn" onClick={refine}>
          <FileStack size={15} />
          在组卷台精修{plan.parts.length > 1 ? '本份' : '副本'}
        </button>
      </div>
      {copied && (
        <p className="pdpl-hint" role="status">
          {copied}
        </p>
      )}
      <PartPicker plan={plan} index={index} select={select} />
      <p className="pdpl-sequence">{describePart(part)}</p>
      <SheetStrip key={index} pages={part} sources={sources} />
      <p className="pdpl-hint">左上角是新页码，下方标出原件代号、原页码及顺时针调整角度。点页面可放大。</p>
      <OrderList plan={plan} select={select} expanded={!!receipt} />
      <Coverage proposal={proposal} />
      <div className="pdpl-filename">
        <label>
          新文件名
          <input
            className="pdpl-field"
            aria-label="新文件名"
            value={title}
            maxLength={96}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <span>{plan.parts.length > 1 ? '.zip' : '.pdf'}</span>
      </div>
      {stem && stem !== title.trim() && (
        <p className="pdpl-hint">
          实际名称将使用 {stem}
          {plan.parts.length > 1 ? '.zip' : '.pdf'}
        </p>
      )}
      <p className="pdpl-hint">
        保留原页文字和图形，不带入批注、链接、书签或阅读笔记。隐藏内容可能仍在。请先用随手扫描处理敏感遮盖。
      </p>
      {review && (
        <div className="pdpl-risks" role="alert">
          {!!marked.length && (
            <p>
              手写、印章或遮盖批注可能丢失，下方内容可能露出。涉及{marked.slice(0, 3).join('、')}
              {marked.length > 3 ? '等 ' + marked.length + ' 份' : ''}。
            </p>
          )}
          {!!layers.length && (
            <p>原件 {layers.join('、')} 含可选图层，结果可能和预览不同，隐藏的内容可能显示。</p>
          )}
          {marked.length > 3 && (
            <details>
              <summary>全部涉及页面</summary>
              {marked.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </details>
          )}
        </div>
      )}
      {(review || receipt) && (
        <label className="pdpl-checkbox">
          <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
          我已核对页码、顺序、旋转{plan.parts.length > 1 ? '及分份' : ''}
          {review ? '，并了解上述风险' : ''}
        </label>
      )}
    </>
  )
}
