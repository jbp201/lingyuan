import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CornerDownLeft, FileClock, FileDiff, Files } from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import type { ChangePart } from './context-parts'

export type Locate = (path: string, line?: number, column?: number, length?: number) => void
type Segment = { from: number; before: number; after: number; title: string; length: number }
const pageSize = 180
function split(patch: string) {
  const lines = patch.split('\n')
  const pages: Segment[] = []
  let old = 0,
    next = 0,
    added = 0,
    removed = 0
  let page: Segment | undefined
  for (let i = 0; i < lines.length; i++) {
    const value = lines[i]
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(value)
    if (match) {
      old = Number(match[1])
      next = Number(match[2])
      pages.push((page = { from: i + 1, before: old, after: next, title: match[3].trim(), length: 0 }))
      continue
    }
    if (!page || (!value && i === lines.length - 1)) continue
    if (page.length === pageSize)
      pages.push((page = { from: i, before: old, after: next, title: page.title, length: 0 }))
    page.length++
    if (value.startsWith('+')) {
      next++
      added++
    } else if (value.startsWith('-')) {
      old++
      removed++
    } else if (value.startsWith(' ')) {
      old++
      next++
    }
  }
  return { lines, pages, added, removed }
}

type Props = {
  patch: string
  target?: 'before' | 'after'
  navigate?: (line: number) => void
  attach?: (text: string) => void
}
export function DiffView({ patch, navigate, target = 'after', attach }: Props) {
  const { lines, pages, added, removed } = useMemo(() => split(patch), [patch])
  const [index, jump] = useState(0)
  const [error, warn] = useState('')
  const body = useRef<HTMLDivElement>(null)
  const page = pages[Math.min(index, pages.length - 1)]
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
    warn('')
  }, [index, patch])
  if (!page) return <pre className="lyc-readout">{patch || '没有可显示的差异，请刷新变更状态。'}</pre>
  let old = page.before,
    next = page.after
  const slice = lines.slice(page.from, page.from + page.length).map((text, i) => {
    const marker = text[0]
    const left = old,
      right = next
    const plus = marker === '+',
      minus = marker === '-',
      info = marker === '\\'
    if (!plus && !info) old++
    if (!minus && !info) next++
    const line = Math.max(1, target === 'after' ? right : left)
    return {
      text,
      old: plus || info ? '' : left,
      next: minus || info ? '' : right,
      at: page.from + i,
      change: plus || minus,
      kind: plus ? 'lyc-add' : minus ? 'lyc-del' : '',
      line,
    }
  })
  const focus = slice.find((item) => item.change)?.line ?? Math.max(1, page.after)
  function include() {
    // A hunk may span multiple pages. Include only the rows shown on this page.
    const header =
      '@@ -' +
      page.before +
      ',' +
      (old - page.before) +
      ' +' +
      page.after +
      ',' +
      (next - page.after) +
      ' @@'
    try {
      attach?.([header, ...slice.map((row) => row.text)].join('\n'))
    } catch (reason) {
      warn(reason instanceof Error ? reason.message : String(reason))
    }
  }
  return (
    <div className="lyc-delta">
      <div className="lyc-delta-bar">
        <span className="lyc-ins">+{added}</span>
        <span className="lyc-out">−{removed}</span>
        <small title={page.title || '按修改位置分页'}>
          片段 {index + 1} / {pages.length}
        </small>
        <IconButton
          icon={ArrowUp}
          label="上一处差异"
          size={14}
          onClick={() => jump(index - 1)}
          disabled={!index}
        />
        <IconButton
          icon={ArrowDown}
          label="下一处差异"
          size={14}
          onClick={() => jump(index + 1)}
          disabled={index + 1 >= pages.length}
        />
        {navigate && (
          <button className="lyc-jump-diff" onClick={() => navigate(focus)}>
            <CornerDownLeft size={13} />
            定位
          </button>
        )}
      </div>
      <div className="lyc-diff" ref={body} tabIndex={0}>
        {page.title && <div className="lyc-range">{page.title}</div>}
        {slice.map((row) => (
          <div key={row.at} className={'lyc-diff-line ' + row.kind}>
            <button
              disabled={!navigate}
              title={navigate ? '定位第 ' + row.line + ' 行' : undefined}
              onClick={() => navigate?.(row.line)}
            >
              <span>{row.old}</span>
              <span>{row.next}</span>
            </button>
            <code>{row.text === '\\ No newline at end of file' ? '文件末尾没有换行符' : row.text}</code>
          </div>
        ))}
      </div>
      {attach && (
        <div className="lyc-diff-context">
          {error && (
            <span className="lyc-error" role="alert">
              {error}
            </span>
          )}
          <button className="text-btn" onClick={include}>
            <Files size={14} />
            将这段差异加入上下文
          </button>
        </div>
      )}
    </div>
  )
}

export type Comparison = {
  title: string
  path: string
  hint: string
  patch: string
  locatable: boolean
  checkpoint?: string
  origin?: ChangePart['origin']
}
export function CompareModal({
  value,
  close,
  open,
  stage,
  timeline,
}: {
  value: Comparison
  close: () => void
  open: Locate
  stage?: (part: ChangePart) => void
  timeline?: () => void
}) {
  const navigate = (line: number) => {
    close()
    open(value.path, line, 1)
  }
  return (
    <Modal title={value.title} hint={value.hint} wide close={close} extra="lyc-modal">
      <div className="lyc-time-patch">
        <div className="lyc-patch-path">
          <FileDiff size={15} />
          {value.path}
        </div>
        {timeline && (
          <button type="button" className="text-btn" onClick={timeline}>
            <FileClock size={14} />
            {value.origin === 'working' || value.origin === 'staged' ? 'Git 文件历史' : '文件时间线'}
          </button>
        )}
      </div>
      <div className="lyc-patch-wrap">
        <DiffView
          patch={value.patch}
          navigate={value.locatable ? navigate : undefined}
          attach={
            stage && value.origin
              ? (text) => {
                  stage({ kind: 'diff', path: value.path, origin: value.origin!, text })
                  close()
                }
              : undefined
          }
        />
      </div>
    </Modal>
  )
}
