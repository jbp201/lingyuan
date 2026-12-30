import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Check, ChevronLeft, ChevronRight, FileDiff, GitBranch, RefreshCw } from 'lucide-react'
import { IconButton, Modal, Spinner } from '../../ui/primitives'
import type { GitReview } from '../GitReview'
import { TimelineOriginal } from '../TimelineOriginal'
import { VersionLines } from '../TimelineReview'
import type { Comparison, Region, RestoreBlock } from '../timeline'
import { pickedResult } from './choice'
import '../timeline.css'
import './hunks.css'

const pageSize = 32
function lines(region: Region) {
  if (!region.count) return region.line === 1 ? '文件开头' : 'L' + (region.line - 1) + ' 后'
  return 'L' + region.line + (region.count > 1 ? '–' + (region.line + region.count - 1) : '')
}
function sample(text: string, area: Region) {
  if (!area.count) return ''
  const end = Math.min(area.to, area.from + 135)
  return text.slice(area.from, end).split('\n', 1)[0].trim() || '空行'
}
const problem = (value: unknown) =>
  value instanceof Error ? value.message : '本次审阅未完成，请重新核对。'

function Picker({
  blocks,
  before,
  after,
  selected,
  focus,
  move,
  pick,
  disabled,
}: {
  blocks: RestoreBlock[]
  before: string
  after: string
  selected: ReadonlySet<number>
  focus: number
  move: (n: number) => void
  pick: (id: number) => void
  disabled: boolean
}) {
  const start = Math.floor(focus / pageSize) * pageSize
  const here = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    here.current?.scrollIntoView({ block: 'nearest' })
  }, [focus])
  return (
    <aside className="lyg-picker" aria-label="可选改动块">
      <div>
        {blocks.slice(start, start + pageSize).map((block) => (
          <div key={block.id} data-current={block.id === focus} className="lyg-row">
            <label>
              <input
                type="checkbox"
                disabled={disabled}
                aria-label={'选择第 ' + (block.id + 1) + ' 块'}
                checked={selected.has(block.id)}
                onChange={() => {
                  move(block.id)
                  pick(block.id)
                }}
              />
            </label>
            <button
              ref={block.id === focus ? here : undefined}
              aria-label={'对照第 ' + (block.id + 1) + ' 块'}
              aria-pressed={block.id === focus}
              type="button"
              onClick={() => move(block.id)}
            >
              <span>
                <b>{block.id + 1}</b>
                <code>{lines(block.before)}</code>
                <small className="lyc-time-minus">−{block.before.count}</small>
                <small className="lyc-time-plus">+{block.after.count}</small>
              </span>
              <code>{sample(after, block.after) || sample(before, block.before)}</code>
            </button>
          </div>
        ))}
      </div>
      {blocks.length > pageSize && (
        <footer>
          <IconButton
            icon={ChevronLeft}
            size={15}
            label="上一页改动块"
            disabled={!start}
            onClick={() => move(start - pageSize)}
          />
          <span>
            {1 + start / pageSize} / {Math.ceil(blocks.length / pageSize)}
          </span>
          <IconButton
            icon={ChevronRight}
            size={15}
            label="下一页改动块"
            disabled={start + pageSize >= blocks.length}
            onClick={() => move(start + pageSize)}
          />
        </footer>
      )}
    </aside>
  )
}

export function HunkReview({
  initial,
  intent,
  workspace,
  dismiss,
  applied,
}: ComponentProps<typeof GitReview>) {
  const [plan, replace] = useState(initial)
  const [chosen, select] = useState<Set<number>>(() => new Set())
  const [focus, move] = useState(0)
  const [full, preview] = useState(false)
  const [progress, wait] = useState<'apply' | 'refresh'>()
  const [issue, warn] = useState('')
  const [expired, expire] = useState(false)
  const pending = useRef(false)
  const blocks = plan.blocks!
  const file = plan.files[0]
  const before = file.before!,
    after = file.after!
  const stage = plan.kind === 'stage'
  const action = stage ? '暂存' : '取消暂存'
  const stale = expired || !!issue
  const disabled = stale || !!progress
  const dirty = workspace.isDirty(file.path)
  const block = blocks[focus]
  const result = useMemo<{ diff?: Comparison; message?: string }>(() => {
    if (!chosen.size) return {}
    try {
      return { diff: pickedResult(file, blocks, chosen) }
    } catch (e) {
      return { message: problem(e) }
    }
  }, [file, blocks, chosen])
  useEffect(() => {
    const timer = setTimeout(() => expire(true), Math.max(0, plan.expires - Date.now()))
    return () => clearTimeout(timer)
  }, [plan])
  function toggle(id: number) {
    if (disabled) return
    const copy = new Set(chosen)
    if (copy.has(id)) copy.delete(id)
    else copy.add(id)
    select(copy)
  }
  function close() {
    if (pending.current) return
    void workspace.discard(plan).catch(() => {})
    dismiss()
  }
  async function confirm() {
    if (pending.current || (!stale && !result.diff)) return
    pending.current = true
    wait(stale ? 'refresh' : 'apply')
    try {
      if (stale) {
        const fresh = await workspace.prepareGit(intent, plan.lease)
        if (!fresh.blocks?.length) {
          await workspace.discard(fresh)
          throw Error('此文件当前无法按块操作，请关闭后重新选择。')
        }
        replace(fresh)
        move(0)
        select(new Set())
        preview(false)
        expire(false)
        warn('')
        return
      }
      const receipt = await workspace.applyGit(
        plan,
        undefined,
        [...chosen].sort((a, b) => a - b),
      )
      applied(receipt, plan)
    } catch (e) {
      warn(problem(e))
    } finally {
      pending.current = false
      wait(undefined)
    }
  }
  const message = issue || (expired ? '审阅已超过 15 分钟，重新审阅后需再次选择改动块。' : result.message)
  return (
    <Modal
      wide
      title={'按块' + action}
      hint={file.path}
      extra="lyc-modal lyg-dialog"
      close={close}
      foot={
        <>
          <button className="btn" type="button" disabled={!!progress} onClick={close}>
            关闭
          </button>
          <button
            className="btn primary"
            type="button"
            disabled={!!progress || (!stale && !result.diff)}
            onClick={() => void confirm()}
          >
            {progress ? <Spinner /> : stale ? <RefreshCw size={15} /> : <Check size={15} />}
            {progress
              ? progress === 'refresh'
                ? '正在复核'
                : '正在整理'
              : stale
                ? '重新审阅'
                : '确认' + action + (chosen.size ? ' · ' + chosen.size + ' 块' : '')}
          </button>
        </>
      }
    >
      <div className="lyg-header">
        <span title={plan.branch}>
          <GitBranch size={15} />
          <bdi>{plan.branch}</bdi>
        </span>
        <strong>
          已选 {chosen.size} / {blocks.length}
        </strong>
        {result.diff && (
          <span className="lyg-totals">
            <small className="lyc-time-minus">
              −{result.diff.blocks.reduce((n, b) => n + b.before.count, 0)}
            </small>
            <small className="lyc-time-plus">
              +{result.diff.blocks.reduce((n, b) => n + b.after.count, 0)}
            </small>
          </span>
        )}
        <button
          className="text-btn"
          type="button"
          disabled={disabled}
          onClick={() =>
            select(chosen.size === blocks.length ? new Set() : new Set(blocks.map((row) => row.id)))
          }
        >
          {chosen.size === blocks.length ? '清空' : '全选'}
        </button>
        <button
          type="button"
          className="text-btn"
          disabled={!result.diff || disabled}
          onClick={() => preview(true)}
        >
          <FileDiff size={14} />
          预览结果
        </button>
      </div>
      <div className="lyg-review">
        <Picker
          blocks={blocks}
          before={before}
          after={after}
          selected={chosen}
          focus={focus}
          move={move}
          pick={toggle}
          disabled={disabled}
        />
        <div className="lyg-inspect">
          <div className="lyg-ctrl">
            <label>
              <input
                type="checkbox"
                checked={chosen.has(focus)}
                disabled={disabled}
                aria-label="选择当前改动块"
                onChange={() => toggle(focus)}
              />
              第 {focus + 1} 块
            </label>
            <select
              aria-label="定位改动块"
              className="lyc-input"
              value={focus}
              onChange={(e) => move(Number(e.currentTarget.value))}
            >
              {blocks.map((item) => (
                <option key={item.id} value={item.id}>
                  {chosen.has(item.id) ? '✓ ' : ''}
                  {item.id + 1} · {lines(item.before)}
                </option>
              ))}
            </select>
            <IconButton
              label="上一改动块"
              size={16}
              disabled={!focus}
              icon={ChevronLeft}
              onClick={() => move(focus - 1)}
            />
            <IconButton
              label="下一改动块"
              size={16}
              disabled={focus + 1 === blocks.length}
              icon={ChevronRight}
              onClick={() => move(focus + 1)}
            />
          </div>
          <div className="lyg-template" key={plan.id + '-' + focus}>
            {(['before', 'after'] as const).map((side) => {
              const old = side === 'before'
              const area = block[side]
              return (
                <section key={side}>
                  <header title={old ? file.from : file.to}>
                    <b>{old ? '当前暂存版' : stage ? '工作区已保存版' : '还原至 HEAD'}</b>
                    <code>{lines(area)}</code>
                    <span className={old ? 'lyc-time-minus' : 'lyc-time-plus'}>
                      {old ? '−' : '+'}
                      {area.count}
                    </span>
                  </header>
                  <VersionLines full text={old ? before : after} region={area} side={side} />
                </section>
              )
            })}
          </div>
        </div>
      </div>
      <div className="lyg-note">
        <p>
          {stage ? '仅将所选块写入暂存区。' : '只把所选块在暂存区还原至 HEAD。'}
          未选块、其他文件和工作区原文保持不变。
        </p>
        {(dirty || (file.mixed && stage)) && (
          <p className="lyc-git-caution">
            {file.mixed && stage ? '此文件已部分暂存，勾选的块会替换对应位置。' : ''}
            {dirty ? '未保存草稿不参与本次操作。' : ''}
          </p>
        )}
        {message && (
          <p className="lyc-error" role="alert">
            {message}
          </p>
        )}
      </div>
      {full && result.diff && (
        <TimelineOriginal
          heading="暂存结果预览"
          title={file.path}
          diff={result.diff}
          close={() => preview(false)}
          inspect={(id) => {
            move(id)
            preview(false)
          }}
        />
      )}
    </Modal>
  )
}
