import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Modal } from './primitives'
import './composer-extras.css'

export function AddActions({
  mobile,
  media,
  common,
  secondary,
  privacy,
  close,
}: {
  mobile: boolean
  media: ReactNode
  common: ReactNode
  secondary: ReactNode
  privacy: ReactNode
  close: () => void
}) {
  if (!mobile)
    return (
      <div className="composer-menu ly-add-desktop">
        {media}
        {common}
        {secondary}
        {privacy}
      </div>
    )
  return (
    <Modal title="添加到对话" close={close} extra="ly-add-sheet">
      <div className="ly-add-quick">{media}</div>
      <div className="ly-add-primary">{common}</div>
      <details
        className="ly-add-secondary"
        onToggle={(event) => {
          const el = event.currentTarget
          if (el.open) el.querySelector('summary')?.scrollIntoView({ block: 'start' })
        }}
      >
        <summary>
          更多操作
          <ChevronDown size={17} />
        </summary>
        {secondary}
      </details>
      <div className="ly-add-private">{privacy}</div>
    </Modal>
  )
}
