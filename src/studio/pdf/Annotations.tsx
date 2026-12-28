import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { BookPlus, Check, Copy, Trash2 } from 'lucide-react'
import type { StudioSummary } from '../contract'
import {
  type PdfMark,
  type PageRect,
  type Source,
  type Work,
  type Collection,
  errorText,
  uid,
} from '../model'
import { createWork, listStudioItems, loadWork, saveWork, previewOf } from '../library'
import { findDoi, mergeSources } from '../research/citations'
import { newSource } from '../research/exchange'
import { Button, Dialog, useCopy, useStudio } from '../shared'
import { turnRect } from './notebook'

export function draftMark(page: number, quote = '', rect?: PageRect): PdfMark {
  return { id: uid(), page, quote, comment: '', color: 'amber', rect }
}

const rectStyle = ({ x, y, w, h }: PageRect) => ({
  left: x * 100 + '%',
  top: y * 100 + '%',
  width: w * 100 + '%',
  height: h * 100 + '%',
})

export function AnnotationLayer({
  marks,
  turn,
  drawing,
  onEdit,
  onDraw,
}: {
  marks: PdfMark[]
  turn: number
  drawing: boolean
  onEdit: (mark: PdfMark) => void
  onDraw: (rect: PageRect) => void
}) {
  const origin = useRef<[number, number] | null>(null)
  const [temporary, setTemporary] = useState<PageRect>()
  const point = (event: PointerEvent<HTMLDivElement>): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect()
    return [
      Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
      Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)),
    ]
  }
  const measure = (event: PointerEvent<HTMLDivElement>) => {
    if (!origin.current) return
    const [x, y] = point(event),
      [a, b] = origin.current
    return { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(x - a), h: Math.abs(y - b) }
  }
  const reset = () => {
    origin.current = null
    setTemporary(undefined)
  }
  return (
    <div
      className="lyx-annotation-layer"
      data-drawing={drawing}
      onPointerDown={(event) => {
        if (!drawing) return
        origin.current = point(event)
        event.currentTarget.setPointerCapture(event.pointerId)
        setTemporary(undefined)
      }}
      onPointerMove={(event) => {
        if (origin.current) setTemporary(measure(event))
      }}
      onPointerUp={(event) => {
        const rect = measure(event)
        reset()
        if (rect && rect.w > 0.008 && rect.h > 0.004) onDraw(turnRect(rect, -turn))
      }}
      onPointerCancel={reset}
    >
      {marks.map(
        (mark, index) =>
          mark.rect && (
            <button
              type="button"
              key={mark.id}
              className={'lyx-rect lyx-color-' + mark.color}
              style={rectStyle(turnRect(mark.rect, turn))}
              title={mark.comment || mark.quote || '第 ' + (index + 1) + ' 处标记'}
              aria-label={'编辑第 ' + (index + 1) + ' 处标记'}
              onClick={() => {
                if (!drawing) onEdit(mark)
              }}
            />
          ),
      )}
      {drawing && temporary && <span className="lyx-rect lyx-color-amber" style={rectStyle(temporary)} />}
    </div>
  )
}

export function HighlightedText({
  text,
  marks,
  edit,
}: {
  text: string
  marks: PdfMark[]
  edit: (m: PdfMark) => void
}) {
  const output: ReactNode[] = []
  let cursor = 0
  const matches = marks
    .map((mark) => ({ mark, at: mark.quote ? text.indexOf(mark.quote) : -1 }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at)
  for (const { mark, at } of matches) {
    if (at < cursor) continue
    output.push(text.slice(cursor, at))
    output.push(
      <mark
        key={mark.id}
        role="button"
        tabIndex={0}
        className={'lyx-color-' + mark.color}
        title={mark.comment}
        onClick={() => edit(mark)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') edit(mark)
        }}
      >
        {mark.quote}
      </mark>,
    )
    cursor = at + mark.quote.length
  }
  output.push(text.slice(cursor))
  return <>{output}</>
}

export function MarkEditor({
  mark,
  existing,
  close,
  save,
  remove,
}: {
  mark: PdfMark
  existing: boolean
  close: () => void
  save: (value: PdfMark) => void
  remove: () => void
}) {
  const [value, setValue] = useState(mark)
  const colors = { amber: '琥珀', mint: '薄荷', violet: '紫罗兰' } as const
  return (
    <Dialog
      title={'第 ' + mark.page + ' 页 · ' + (mark.rect ? '框选批注' : '摘录与批注')}
      onClose={close}
      footer={
        <>
          {existing && (
            <Button icon={Trash2} tone="danger" onClick={remove}>
              删除
            </Button>
          )}
          <Button onClick={close}>取消</Button>
          <Button
            icon={Check}
            tone="primary"
            disabled={!value.quote.trim() && !value.comment.trim() && !value.rect}
            onClick={() => save(value)}
          >
            保存批注
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-wrap">
          {(['amber', 'mint', 'violet'] as const).map((color) => (
            <button
              key={color}
              type="button"
              className={'lyx-swatch lyx-color-' + color}
              aria-label={colors[color]}
              aria-pressed={color === value.color}
              onClick={() => setValue({ ...value, color })}
            >
              {color === value.color && <Check size={16} />}
            </button>
          ))}
          <span className="lyx-muted">标记颜色</span>
        </div>
        {value.crop && <img className="lyx-mark-image" src={value.crop.data} alt="PDF 框选区域" />}
        <label className="lyx-field">
          摘录原文
          <textarea
            rows={5}
            value={value.quote}
            onChange={(e) => setValue({ ...value, quote: e.target.value })}
            placeholder={
              mark.rect
                ? '框选标记不自动识别文字，可手动摘录。'
                : '在文字视图中先选取一段原文，可自动带入。'
            }
          />
        </label>
        <label className="lyx-field">
          我的批注
          <textarea
            rows={4}
            value={value.comment}
            onChange={(e) => setValue({ ...value, comment: e.target.value })}
            placeholder="写下与课题的关系、潜在的证据缺口或后续问题…"
          />
        </label>
        <p className="lyx-muted">批注保存在作品库，导出阅读笔记时会附上页码。PDF 原件不变。</p>
      </div>
    </Dialog>
  )
}

export function ClipToLibrary({
  documentId,
  title,
  page,
  referenceText,
  note,
  close,
}: {
  documentId: string
  title: string
  page: number
  referenceText: string
  note: string
  close: () => void
}) {
  const { scope, notify } = useStudio()
  const [libraries, setLibraries] = useState<StudioSummary[]>([])
  const [which, setWhich] = useState('')
  const [work, setWork] = useState<Work<Collection>>()
  const [sourceId, setSourceId] = useState('')
  const [doi, setDoi] = useState(findDoi(referenceText))
  const [name, setName] = useState(title)
  const [clip, setClip] = useState(note)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const copy = useCopy()
  useEffect(() => {
    let live = true
    void listStudioItems(scope)
      .then((all) => {
        if (!live) return
        const books = all.filter((item) => item.kind === 'research')
        setLibraries(books)
        setWhich(books[0]?.id ?? '')
      })
      .catch((e) => setError(errorText(e)))
    return () => {
      live = false
    }
  }, [scope])
  useEffect(() => {
    let live = true
    setWork(undefined)
    setSourceId('')
    if (which)
      void loadWork(which, scope)
        .then((next) => {
          if (!live || next.content.kind !== 'research') return
          const collection = { ...next, content: next.content }
          setWork(collection)
          const matched = next.content.sources.find(
            (item) =>
              item.readings?.some((r) => r.documentId === documentId) ||
              (doi && item.doi?.toLowerCase() === doi.toLowerCase()),
          )
          if (matched) setSourceId(matched.key)
        })
        .catch((e) => setError(errorText(e)))
    return () => {
      live = false
    }
  }, [which, scope, documentId])

  async function store() {
    if (working) return
    setWorking(true)
    setError('')
    try {
      const entries = work?.content.sources ?? []
      const found = entries.find((item) => item.key === sourceId)
      const id = findDoi(doi)
      if (!found && doi.trim() && !id) throw new Error('请检查 DOI，或留空。')
      if (!found && !name.trim()) throw new Error('请填写题名。')
      const row: Source = found ?? { ...newSource(), type: 'other', title: name.trim(), doi: id }
      const links = row.readings ?? []
      const next: Source = {
        ...row,
        notes: [row.notes, '第 ' + page + ' 页　' + clip.trim()].filter(Boolean).join('\n\n'),
        readings: links.some((link) => link.documentId === documentId && link.page === page)
          ? links
          : [...links, { documentId, title, page }],
      }
      if (!found && mergeSources(entries, [next]).skipped)
        throw new Error('该 DOI 已在文献库，请从列表中选择对应题录。')
      const content: Collection = {
        kind: 'research',
        style: work?.content.style ?? 'gb',
        sources: found ? entries.map((s) => (s.key === found.key ? next : s)) : [...entries, next],
      }
      if (work) {
        await saveWork(
          {
            ...work,
            content,
            preview: previewOf(content),
            updatedAt: Date.now(),
            revision: work.revision + 1,
          },
          work.revision,
          scope,
        )
      } else await createWork('我的文献库', content, scope)
      notify('阅读笔记已关联到文献库')
      close()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setWorking(false)
    }
  }
  return (
    <Dialog
      title="加入文献笔记"
      onClose={close}
      footer={
        <>
          <Button icon={Copy} onClick={() => void copy(clip)}>
            复制
          </Button>
          <Button
            tone="primary"
            icon={BookPlus}
            disabled={working || !clip.trim() || Boolean(which && !work)}
            onClick={() => void store()}
          >
            关联第 {page} 页
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <label className="lyx-field">
          目标文献库
          <select disabled={working} value={which} onChange={(e) => setWhich(e.target.value)}>
            {libraries.map((lib) => (
              <option key={lib.id} value={lib.id}>
                {lib.title}
              </option>
            ))}
            <option value="">新建文献库</option>
          </select>
        </label>
        {work && (
          <label className="lyx-field">
            对应题录
            <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              <option value="">新建本地题录</option>
              {work.content.sources.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.title || item.doi}
                </option>
              ))}
            </select>
          </label>
        )}
        {!sourceId && (
          <>
            <label className="lyx-field">
              题名（请核对文件名）
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="lyx-field">
              DOI（可选，请核对）
              <input value={doi} onChange={(e) => setDoi(e.target.value)} />
            </label>
          </>
        )}
        <label className="lyx-field">
          将要添加的笔记
          <textarea rows={6} value={clip} onChange={(e) => setClip(e.target.value)} />
        </label>
        {error && (
          <p className="lyx-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
