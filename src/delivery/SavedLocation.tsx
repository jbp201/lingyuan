import { useRef, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { call } from '../platform/desktop'
import { scope, useStoreStatus, warn } from '../core/app'
import { Spinner } from '../ui/primitives'
import './saved-location.css'

export type SavedCopy = { name: string; receipt?: string }
export function useSavedLocation() {
  const [saved, keep] = useState<SavedCopy>()
  const [pending, wait] = useState(false)
  const current = useRef<SavedCopy | undefined>(undefined)
  const [session] = useState(useStoreStatus.getState)
  const active = () => session.ready && session === useStoreStatus.getState() && scope() === session.scope
  const remember = (next: SavedCopy) => {
    if (!active()) return
    current.current = next
    keep(next.receipt ? next : undefined)
  }
  const reveal = async () => {
    if (!active() || !saved?.receipt || pending) return
    wait(true)
    try {
      await call('file.locate', saved.receipt)
    } catch (e) {
      if (active() && current.current === saved) {
        keep(undefined)
        warn(e)
      }
    } finally {
      wait(false)
    }
  }
  return {
    remember,
    button:
      saved && active() ? (
        <button
          type="button"
          className="ly-saved-location"
          title={'在资源管理器中显示 ' + saved.name}
          aria-label={'显示位置 · ' + saved.name}
          disabled={pending}
          onClick={() => void reveal()}
        >
          {pending ? <Spinner /> : <FolderOpen size={15} />}显示位置
        </button>
      ) : null,
  }
}
