import { useEffect, useId, useRef, type ReactNode } from 'react'
import { BookOpen, ChartColumn, FileText, NotebookPen, PanelsTopLeft, ScrollText, X } from 'lucide-react'
import { kindNames } from '../studio/model'
import type { KnowledgeHit, KnowledgeSource } from './contract'
import type { CurrentIndex } from './freshness'

type Kind = KnowledgeSource['kind']
export const names: Record<Kind, string> = { ...kindNames, note: '笔记' }
const glyphs = {
  document: FileText,
  pdf: ScrollText,
  research: BookOpen,
  sheet: ChartColumn,
  slides: PanelsTopLeft,
  note: NotebookPen,
}
const tones = {
  document: 'blue',
  pdf: 'rose',
  research: 'violet',
  sheet: 'teal',
  slides: 'amber',
  note: '',
}
export function SourceIcon({ kind }: { kind: Kind }) {
  const Glyph = glyphs[kind]
  return (
    <span className={'tone row-icon lyk-icon ' + tones[kind]} aria-hidden>
      <Glyph size={18} strokeWidth={1.8} />
    </span>
  )
}
export function sourceInfo(index: CurrentIndex) {
  const { source, status } = index
  if (status === 'missing') return '原件已移除'
  if (status === 'changed') return '内容有更新'
  return [
    names[source.kind],
    source.pages ? source.pages + ' 页' : '',
    source.count.toLocaleString() + ' 段',
    source.unreadablePages ? source.unreadablePages + ' 页无正文' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export const currentHit = (hit: KnowledgeHit, index?: CurrentIndex) =>
  !!index && index.status === 'ready' && index.revision === hit.revision

export function updateSet<T>(values: ReadonlySet<T>, id: T) {
  const next = new Set(values)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export function Dialog({
  title,
  hint,
  wide,
  children,
  footer,
  close,
}: {
  title: string
  hint?: ReactNode
  wide?: boolean
  children: ReactNode
  footer?: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const onClose = useRef(close)
  useEffect(() => {
    onClose.current = close
  }, [close])
  useEffect(() => {
    const element = ref.current!
    element.showModal()
    const back = (e: Event) => {
      if (
        e.defaultPrevented ||
        !element.open ||
        Array.from(document.querySelectorAll('dialog[open]')).at(-1) !== element
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose.current()
    }
    window.addEventListener('lingyuan:back', back, true)
    return () => {
      window.removeEventListener('lingyuan:back', back, true)
      element.close()
    }
  }, [])
  return (
    <dialog
      className={'sheet-modal lyk-dialog' + (wide ? ' wide' : '')}
      aria-labelledby={id}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const { left, top, right, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) close()
      }}
    >
      <header className="modal-title">
        <div>
          <h2 id={id}>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        <button className="icon-btn" aria-label="关闭" onClick={close}>
          <X size={20} />
        </button>
      </header>
      <div className="modal-scroll">{children}</div>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </dialog>
  )
}

export function ErrorLine({ message, clear }: { message: string; clear?: () => void }) {
  if (!message) return null
  return (
    <div className="alert-panel" role="alert">
      <span className="flex-1">{message}</span>
      {clear && (
        <button className="icon-btn" aria-label="关闭提示" onClick={clear}>
          <X size={16} />
        </button>
      )}
    </div>
  )
}

export function QueryInput({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (text: string) => void
  placeholder: string
}) {
  return (
    <div className="search-box">
      <input
        value={value}
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}
