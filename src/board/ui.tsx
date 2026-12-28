import { useState, useEffect, useId, useRef, type ReactNode } from 'react'
import { clean } from './parse'
import { X, type LucideIcon } from 'lucide-react'

export function ToolButton({
  name,
  title,
  icon: Icon,
  onClick,
  active,
  disabled,
  danger,
  label,
}: {
  name: string
  title?: string
  icon: LucideIcon
  onClick: () => void
  active?: boolean
  disabled?: boolean
  danger?: boolean
  label?: boolean
}) {
  return (
    <button
      type="button"
      title={title || name}
      aria-label={name}
      onClick={onClick}
      disabled={disabled}
      className={'lyb-tool' + (label ? ' lyb-labelled' : '') + (danger ? ' lyb-negative' : '')}
      aria-pressed={active}
    >
      <Icon size={17} strokeWidth={1.85} />
      {label && <span>{name}</span>}
    </button>
  )
}

export function Dialog({
  title,
  hint,
  children,
  footer,
  close,
  wide,
}: {
  title: string
  hint?: string
  children: ReactNode
  footer?: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const current = useRef(close)
  const id = useId()
  useEffect(() => {
    current.current = close
  }, [close])
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    const first = el.querySelector<HTMLInputElement>('[data-first]')
    if (first) {
      first.focus()
      first.select()
    }
    const back = (event: Event) => {
      if (
        event.defaultPrevented ||
        !el.open ||
        Array.from(document.querySelectorAll('dialog[open]')).at(-1) !== el
      )
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      current.current()
    }
    window.addEventListener('lingyuan:back', back, true)
    return () => {
      window.removeEventListener('lingyuan:back', back, true)
      el.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={'sheet-modal lyb-dialog' + (wide ? ' wide' : '')}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.currentTarget !== e.target) return
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) close()
      }}
    >
      <header className="modal-title">
        <div>
          <h2 id={id}>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        <button aria-label="关闭" className="icon-btn" onClick={close}>
          <X size={20} />
        </button>
      </header>
      <div className="modal-scroll">{children}</div>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </dialog>
  )
}
export function Options<T extends string>({
  label,
  value,
  items,
  choose,
}: {
  label: string
  value: T
  items: Record<T, string>
  choose: (key: T) => void
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => choose(e.target.value as T)}>
        {Object.entries<string>(items).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Alert({ error }: { error?: string }) {
  return error ? (
    <div role="alert" className="alert-panel">
      {error}
    </div>
  ) : null
}

export function NameDialog({
  title,
  copy,
  busy,
  close,
  save,
}: {
  title: string
  copy: boolean
  busy: boolean
  close: () => void
  save: (value: string) => void
}) {
  const [name, rename] = useState(copy ? title.slice(0, 110) + ' · 副本' : title)
  return (
    <Dialog
      title={copy ? '另存副本' : '重命名白板'}
      close={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!clean(name) || busy} onClick={() => save(clean(name))}>
            保存
          </button>
        </>
      }
    >
      <input
        className="input"
        data-first
        aria-label="白板名称"
        value={name}
        maxLength={120}
        onChange={(e) => rename(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && clean(name) && !busy) save(clean(name))
        }}
      />
    </Dialog>
  )
}
