import { useEffect, useRef, useState } from 'react'
import { Check, Layers } from 'lucide-react'
import { toast, warn } from '../core/app'
import { Confirm, Modal, Spinner } from '../ui/primitives'
import { appendMasks, BatchMasks } from './BatchMasks'
import type { ScanBook, ScanMark, ScanPage } from './contract'
import { thumbnail } from './images'
import type { Archive } from './library'
import { MarkCanvas, type Mode } from './MarkCanvas'
import { firstPen, MarkToolbar } from './MarkToolbar'
import { masks, masksChanged, pageText, withMarks } from './marks'
import './marks.css'

type History = { before: ScanMark[][]; marks: ScanMark[]; after: ScanMark[][] }
type Tab = 'leave' | 'batch' | 'confirm'
type Props = { book: ScanBook; page: ScanPage; archive: Archive; close: () => void }

export function MarkEditor({ book: sourceBook, page: sourcePage, archive, close }: Props) {
  const [book] = useState(sourceBook)
  const [page] = useState(sourcePage)
  const [initial] = useState(() => page.marks ?? [])
  const [history, setHistory] = useState<History>({ marks: initial, before: [], after: [] })
  const [mode, setMode] = useState<Mode>('mask')
  const [pen, setPen] = useState(firstPen)
  const [dialog, open] = useState<Tab>()
  const [selected, choose] = useState<number[]>([])
  const [busy, progress] = useState(0)
  const [saving, setSaving] = useState(false)
  const [problem, fail] = useState('')
  const work = useRef<AbortController | null>(null)
  const { marks } = history
  const boxes = masks(marks)
  const edits = new Map<ScanPage, ScanMark[]>()
  if (initial.length !== marks.length || initial.some((item, i) => item !== marks[i]))
    edits.set(page, marks)
  for (const n of selected) {
    const target = book.pages[n - 1]
    if (!target || target === page) continue
    const next = appendMasks(target, boxes)
    if (next && next !== target.marks) edits.set(target, next)
  }
  const cleared = [...edits].filter(([p, next]) => pageText(p).trim() && masksChanged(p, next)).length
  const dirty = edits.size > 0
  const canBatch = boxes.length > 0 && book.pages.length > 1
  const safeExit = () => {
    if (saving) return
    if (busy) return work.current?.abort()
    if (dirty) open('leave')
    else close()
  }
  function resetPicks() {
    choose([])
    fail('')
    if (mode === 'inspect') setMode('mask')
  }
  function change(next: ScanMark[]) {
    if (work.current) return
    resetPicks()
    setHistory(({ marks, before }) => ({ marks: next, before: [...before.slice(-79), marks], after: [] }))
  }
  function undo() {
    resetPicks()
    setHistory((h) => {
      const prev = h.before.at(-1)
      if (!prev) return h
      return { before: h.before.slice(0, -1), marks: prev, after: [...h.after, h.marks] }
    })
  }
  function redo() {
    resetPicks()
    setHistory((h) => {
      const next = h.after.at(-1)
      if (!next) return h
      return { after: h.after.slice(0, -1), marks: next, before: [...h.before, h.marks] }
    })
  }
  useEffect(() => {
    function abort() {
      work.current?.abort()
    }
    window.addEventListener('lingyuan:scope-leave', abort)
    return () => {
      abort()
      window.removeEventListener('lingyuan:scope-leave', abort)
    }
  }, [])
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (dialog || busy || e.isComposing || !(e.ctrlKey || e.metaKey)) return
      const key = e.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      e.preventDefault()
      if (e.shiftKey || key === 'y') redo()
      else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function apply() {
    if (work.current || !dirty) return
    const controller = new AbortController()
    const { signal } = controller
    work.current = controller
    open(undefined)
    fail('')
    try {
      const updated = new Map<ScanPage, ScanPage>()
      for (const [target, next] of edits) {
        progress(updated.size + 1)
        const result = withMarks(target, next)
        result.thumb = await thumbnail(archive.scope, result, signal)
        updated.set(target, result)
      }
      signal.throwIfAborted()
      // Commit the full batch, safe thumbnails and invalidated OCR in a single shelf snapshot.
      setSaving(true)
      archive.replaceMarkedPages(updated)
      try {
        await archive.flush()
        if (!signal.aborted)
          toast(
            cleared ? `已更新 ${edits.size} 页，请重新识别遮挡有变动的页面。` : `已更新 ${edits.size} 页`,
          )
      } catch (error) {
        if (!signal.aborted) warn(error)
      }
      if (!signal.aborted) close()
    } catch (error) {
      fail(
        signal.aborted
          ? '已停止处理，尚未应用标记。'
          : error instanceof Error
            ? error.message
            : '未能应用标记。',
      )
    } finally {
      work.current = null
      setSaving(false)
      progress(0)
    }
  }

  return (
    <Modal
      title={`遮挡与手写 · 第 ${book.pages.indexOf(page) + 1} 页`}
      extra="lys-mark-dialog"
      wide
      close={safeExit}
      foot={
        <>
          <span className="lys-change-count">
            {boxes.length} 处遮挡 · {marks.length - boxes.length} 笔
          </span>
          {!!busy && !saving && (
            <button className="btn" onClick={safeExit}>
              停止处理
            </button>
          )}
          {canBatch && !busy && (
            <button className="btn" onClick={() => open('batch')} data-scan-action="batch-mask">
              <Layers size={16} />
              {selected.length ? `另选 ${selected.length} 页` : '跨页遮挡'}
            </button>
          )}
          <button
            className="btn primary"
            data-scan-action="apply-marks"
            disabled={!!busy}
            onClick={() => {
              if (!dirty) close()
              else if (cleared) open('confirm')
              else void apply()
            }}
          >
            {busy ? <Spinner /> : <Check size={16} />}
            {saving
              ? '正在保存'
              : busy
                ? `${busy} / ${edits.size}`
                : dirty
                  ? edits.size > 1
                    ? `应用到 ${edits.size} 页`
                    : '应用标记'
                  : '完成'}
          </button>
        </>
      }
    >
      <div className="lys-mark-inner" inert={!!busy}>
        <MarkToolbar
          mode={mode}
          setMode={setMode}
          pen={pen}
          setPen={setPen}
          clear={() => change([])}
          undo={undo}
          redo={redo}
          canUndo={history.before.length > 0}
          canRedo={history.after.length > 0}
          empty={!marks.length}
        />
        <MarkCanvas
          key={mode === 'inspect' ? 'inspect' : 'edit'}
          mode={mode}
          pen={pen}
          scope={archive.scope}
          page={page}
          marks={marks}
          change={change}
        />
        <p className="lys-mark-note" role="status">
          {problem ||
            (selected.length
              ? '已选择其他页面。继续修改标记需重新选页。'
              : '草稿可恢复原图。导出时标记写入像素，遮挡无法移除。')}
        </p>
      </div>
      {dialog === 'leave' && (
        <Confirm
          title="放弃本次标记？"
          danger
          action="放弃修改"
          close={() => open(undefined)}
          confirm={close}
        >
          尚未应用的遮挡和手写会丢失，已保存的扫描页保持原样。
        </Confirm>
      )}
      {dialog === 'confirm' && (
        <Confirm
          title="更新遮挡并清除旧文字？"
          action="确认应用"
          close={() => open(undefined)}
          confirm={() => void apply()}
        >
          为避免保留被遮挡的信息，将清除 {cleared}{' '}
          页已有识别和校对文字，之后可重新识别。已导出的文件不受影响。
        </Confirm>
      )}
      {dialog === 'batch' && (
        <BatchMasks
          scope={archive.scope}
          pages={book.pages}
          current={page}
          marks={marks}
          selected={selected}
          close={() => open(undefined)}
          choose={(numbers) => {
            choose(numbers)
            open(undefined)
          }}
        />
      )}
    </Modal>
  )
}
