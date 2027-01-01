import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { AlertCircle, ArrowLeft, Check, ChevronRight, LoaderCircle, X } from 'lucide-react'
import { back, show, useUI, warn } from '../core/app'

export type Glyph = ComponentType<{ size?: number | string; className?: string; strokeWidth?: number }>
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <img
      className="brand-mark"
      alt="灵元"
      draggable={false}
      width={size}
      height={size}
      src="./lingyuan.svg"
    />
  )
}
export function Spinner() {
  return <LoaderCircle className="spin" size={17} />
}
export function Loading({ label = '正在打开' }: { label?: string }) {
  return (
    <div className="loading">
      <Spinner />
      {label}
    </div>
  )
}
export function Toast() {
  const msg = useUI((s) => s.notice)
  if (!msg) return null
  return (
    <div className={'toast ' + msg.type} role="status" key={msg.id}>
      {msg.type === 'ok' ? <Check size={17} /> : <AlertCircle size={17} />}
      <span>{msg.text}</span>
      <button className="icon-btn" aria-label="关闭提示" onClick={() => show({ notice: undefined })}>
        <X size={15} />
      </button>
    </div>
  )
}
export function IconButton({
  label,
  icon: Icon,
  onClick,
  active,
  disabled,
  size = 18,
  extra = '',
}: {
  label: string
  icon: Glyph
  onClick: () => void
  active?: boolean
  disabled?: boolean
  size?: number
  extra?: string
}) {
  return (
    <button
      type="button"
      className={'icon-btn ' + (active ? 'active ' : '') + extra}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={size} />
    </button>
  )
}
export function Modal({
  title,
  hint,
  children,
  close,
  headerControls,
  foot,
  wide = false,
  small = false,
  extra = '',
}: {
  title: string
  hint?: string
  children: ReactNode
  close: () => void
  headerControls?: ReactNode
  foot?: ReactNode
  wide?: boolean
  small?: boolean
  extra?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    ref = useRef(close)
  ref.current = close
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    const onBack = (event: Event) => {
      if (!d.open || d !== Array.from(document.querySelectorAll('dialog[open]')).at(-1)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      ref.current()
    }
    window.addEventListener('lingyuan:back', onBack, { capture: true })
    return () => {
      window.removeEventListener('lingyuan:back', onBack, { capture: true })
      d.close()
      // React can detach the dialog before its native close event reaches the document.
      window.dispatchEvent(new Event('lingyuan:dialog-closed'))
    }
  }, [])
  return (
    <dialog
      className={'sheet-modal ' + extra + (wide ? ' wide' : '') + (small ? ' small' : '')}
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        // React also delivers a nested dialog's cancel event to its parent.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            close()
        }
      }}
    >
      <div className="modal-title">
        <div>
          <h2>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        {headerControls}
        <IconButton icon={X} label="关闭" onClick={close} />
      </div>
      <div className="modal-scroll">{children}</div>
      {foot && <footer className="modal-foot">{foot}</footer>}
    </dialog>
  )
}
export function Page({
  title,
  caption,
  children,
  action,
  extra = '',
}: {
  title: string
  caption?: string
  children: ReactNode
  action?: ReactNode
  extra?: string
}) {
  return (
    <div className={'page-scroll ' + extra}>
      <div className="page-wrap">
        <div className="page-title">
          <div>
            <h1>{title}</h1>
            {caption && <p>{caption}</p>}
          </div>
          <div className="row">{action}</div>
        </div>
        {children}
      </div>
    </div>
  )
}
export function Back() {
  return <IconButton icon={ArrowLeft} label="返回" onClick={back} />
}
export function Empty({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: Glyph
  title: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="blank">
      <div className="blank-art">
        <Icon size={28} />
      </div>
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
      {action}
    </div>
  )
}
export function Row({
  icon: Icon,
  title,
  note,
  onClick,
  children,
  accent,
}: {
  icon?: Glyph
  title: ReactNode
  note?: ReactNode
  onClick?: () => void
  children?: ReactNode
  accent?: string
}) {
  const body = (
    <>
      {Icon && (
        <span className={'row-icon tone ' + (accent || 'indigo')}>
          <Icon size={19} />
        </span>
      )}
      <div className="row-data">
        <strong>{title}</strong>
        {note && <small>{note}</small>}
      </div>
      {children}
      {onClick && <ChevronRight size={17} className="muted" />}
    </>
  )
  return onClick ? (
    <button type="button" className="link-row" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="link-row">{body}</div>
  )
}
export function Toggle({
  value,
  onChange,
  label,
  disabled = false,
}: {
  value: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      className="toggle"
      disabled={disabled}
      onClick={() => onChange(!value)}
    >
      <span />
    </button>
  )
}
export function Confirm({
  title,
  children,
  action = '确认',
  danger,
  confirm,
  close,
}: {
  title: string
  children: ReactNode
  action?: string
  danger?: boolean
  confirm: () => void | Promise<void>
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try {
      await confirm()
      close()
    } catch (e) {
      warn(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={title}
      small
      close={close}
      foot={
        <>
          <button className="btn" onClick={close} disabled={busy}>
            取消
          </button>
          <button
            className={'btn ' + (danger ? 'negative' : 'primary')}
            disabled={busy}
            onClick={() => void run()}
          >
            {busy && <Spinner />}
            {action}
          </button>
        </>
      }
    >
      <div className="explain">{children}</div>
    </Modal>
  )
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function errorCaption(text?: string) {
  return text ? (
    <div className="alert-panel">
      <AlertCircle size={17} />
      <span>{text}</span>
    </div>
  ) : null
}
