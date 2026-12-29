import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { Confirm, IconButton, Modal } from '../../ui/primitives'
import type { Run } from './layout'
import type { ProofPage, ReviewPrompt } from './status'

/** Decode only the selected, already rendered, unmasked sheet. Changing pages closes the bitmap. */
function Detail({ page, line }: { page: ProofPage; line: number }) {
  const [bitmap, load] = useState<ImageBitmap | null>()
  const ref = useRef<HTMLCanvasElement>(null)
  const run = page.runs[line]
  useEffect(() => {
    let live = true
    let opened: ImageBitmap | undefined
    void createImageBitmap(new Blob([Uint8Array.from(page.image)], { type: 'image/jpeg' })).then(
      (image) => {
        if (!live) return image.close()
        opened = image
        load(image)
      },
      () => {
        if (live) load(null)
      },
    )
    return () => {
      live = false
      opened?.close()
    }
  }, [page])

  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas || !bitmap) return
    const h = Math.max(1, run.height * bitmap.height)
    const x = Math.max(0, Math.floor(run.left * bitmap.width - h * 0.25))
    const y = Math.max(0, Math.floor(run.top * bitmap.height - h * 0.22))
    const right = Math.min(bitmap.width, Math.ceil((run.left + run.width) * bitmap.width + h * 0.25))
    const bottom = Math.min(bitmap.height, Math.ceil((run.top + run.height) * bitmap.height + h * 0.22))
    const w = (canvas.width = Math.max(1, right - x))
    const height = (canvas.height = Math.max(1, bottom - y))
    canvas.style.width = Math.round(w * Math.min(3, 40 / h)) + 'px'
    const ctx = canvas.getContext('2d')
    if (ctx) ctx.drawImage(bitmap, x, y, w, height, 0, 0, w, height)
    else load(null)
    if (canvas.parentElement) canvas.parentElement.scrollLeft = 0
  }, [bitmap, run])

  return (
    <div className="lys-proof-detail" tabIndex={0} role="region" aria-label="本段图像，可横向查看">
      {bitmap ? (
        <canvas ref={ref} aria-label={'第 ' + page.number + ' 页第 ' + (line + 1) + ' 段图像'} />
      ) : (
        <small>{bitmap === null ? '局部预览不可用，请对照纸张核对。' : '正在读取本段图像…'}</small>
      )}
    </div>
  )
}

const group = 40
const uncertain = (run: Run) => (run.weakest ?? 1) < 0.65

export function Proofread({ pages, answer }: { pages: ProofPage[]; answer: ReviewPrompt['answer'] }) {
  const [index, select] = useState(0)
  const [line, focus] = useState(0)
  const [edits, change] = useState(() => new Map<Run, string>())
  const [leaving, confirm] = useState(false)
  const fields = useRef<HTMLDivElement>(null)
  const page = pages[index]
  const offset = Math.floor(line / group) * group
  const total = useMemo(() => pages.reduce((n, p) => n + p.runs.length, 0), [pages])
  const empty = [...edits.values()].filter((value) => !value.trim()).length === total

  function move(next: number) {
    focus(0)
    select(next)
  }
  function update(run: Run, text: string) {
    change((previous) => {
      const next = new Map(previous)
      if (text === run.text) next.delete(run)
      else next.set(run, text)
      return next
    })
  }
  function cancel() {
    if (edits.size) confirm(true)
    else answer('cancel')
  }
  function advance() {
    const next = line + 1
    if (next < page.runs.length) focus(next)
    else if (index + 1 < pages.length) move(index + 1)
    else return
    requestAnimationFrame(() =>
      fields.current?.querySelector<HTMLInputElement>('[data-active=true] input')?.focus(),
    )
  }

  return (
    <Modal
      title="核对检索文字"
      hint="仅用于这份 PDF，不改动扫描草稿。清空文字无法遮挡图像。"
      extra="lys-dialog lys-search-review lys-proof"
      close={cancel}
      foot={
        <>
          <small role="status">{edits.size ? '已修改 ' + edits.size + ' 段' : '未修改'}</small>
          <button className="btn" type="button" onClick={cancel}>
            取消导出
          </button>
          <button className="btn primary" type="button" onClick={() => answer(edits)}>
            {empty ? '导出图片 PDF' : '确认并继续'}
          </button>
        </>
      }
    >
      <div className="lys-proof-nav">
        <IconButton
          icon={ChevronLeft}
          label="上一核对页"
          disabled={!index}
          onClick={() => move(index - 1)}
        />
        <select aria-label="选择核对页" value={index} onChange={(e) => move(Number(e.currentTarget.value))}>
          {pages.map((p, at) => (
            <option key={p.number} value={at}>
              第 {p.number} 页 · {p.runs.length} 段
            </option>
          ))}
        </select>
        <IconButton
          icon={ChevronRight}
          label="下一核对页"
          disabled={index + 1 >= pages.length}
          onClick={() => move(index + 1)}
        />
        {page.runs.length > group && (
          <select
            aria-label="选择文字段落范围"
            value={offset}
            onChange={(e) => focus(Number(e.currentTarget.value))}
          >
            {Array.from({ length: Math.ceil(page.runs.length / group) }, (_, i) => (
              <option key={i} value={i * group}>
                {i * group + 1}–{Math.min(page.runs.length, (i + 1) * group)} 段
              </option>
            ))}
          </select>
        )}
      </div>
      <Detail key={page.number} page={page} line={line} />
      <small className="lys-proof-tip">
        点序号对照图像，点文字修改。标有「!」的段落识别不确定，请特别核对数字和单位。
      </small>
      <div className="lys-proof-fields" ref={fields} key={page.number + '-' + offset}>
        {page.runs.slice(offset, offset + group).map((run, i) => {
          const at = offset + i
          const label = '第 ' + page.number + ' 页第 ' + (at + 1) + ' 段'
          const check = uncertain(run) && !edits.has(run)
          return (
            <div key={page.number + '-' + at} data-active={at === line}>
              <button
                type="button"
                aria-label={'查看' + label + '图像'}
                aria-pressed={at === line}
                onClick={() => focus(at)}
              >
                {at + 1}
                {check && <b>!</b>}
              </button>
              <input
                value={edits.get(run) ?? run.text}
                aria-label={label + (check ? '，识别不确定' : '')}
                placeholder="此段将不含检索文字"
                autoComplete="off"
                spellCheck={false}
                maxLength={Math.max(512, run.text.length + 64)}
                enterKeyHint="next"
                onFocus={() => focus(at)}
                onChange={(e) => update(run, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                  e.preventDefault()
                  advance()
                }}
              />
              <IconButton
                icon={RotateCcw}
                label={'还原' + label}
                disabled={!edits.has(run)}
                onClick={() => {
                  focus(at)
                  update(run, run.text)
                }}
              />
            </div>
          )
        })}
      </div>
      {leaving && (
        <Confirm
          title="放弃本次核对？"
          action="放弃并取消导出"
          danger
          close={() => confirm(false)}
          confirm={() => answer('cancel')}
        >
          已修改的 {edits.size} 段文字不会保留。扫描草稿不受影响。
        </Confirm>
      )}
    </Modal>
  )
}
