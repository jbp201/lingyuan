import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookOpenText } from 'lucide-react'
import { scope, useStoreStatus } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import type { TextSource } from './document'
const Reader = lazy(() => import('./Reader'))

/** Changing a file resets every offset and temporary excerpt. Never put
 * source text into a React key, local storage or a second project binding. */
export function InlineReader(source: TextSource) {
  const [owner] = useState(scope)
  const owned = useStoreStatus((s) => s.ready && s.scope === owner)
  const key = useMemo(
    () => crypto.randomUUID(),
    [source.name, source.text, source.firstLine, source.firstColumn, source.origin, source.note],
  )
  if (!owned) return null
  return (
    <Suspense fallback={<Spinner />}>
      <Reader key={key} source={source} />
    </Suspense>
  )
}

export function ReadButton(source: TextSource) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [snapshot, set] = useState<{ owner: string; value: TextSource }>()
  const owner = useStoreStatus((s) => (s.ready ? s.scope : undefined))
  const valid =
    snapshot &&
    owner === snapshot.owner &&
    snapshot.value.text === source.text &&
    snapshot.value.name === source.name &&
    snapshot.value.origin === source.origin &&
    snapshot.value.firstLine === source.firstLine &&
    snapshot.value.firstColumn === source.firstColumn
  const close = () => {
    set(undefined)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  useEffect(() => {
    if (!snapshot) return
    if (!valid) {
      set(undefined)
      return
    }
    const reset = () => set(undefined)
    window.addEventListener('lingyuan:scope-leave', reset)
    return () => window.removeEventListener('lingyuan:scope-leave', reset)
  }, [snapshot, valid])
  if (!source.text || !owner) return null
  return (
    <>
      <button
        type="button"
        className="text-btn lytr-open"
        ref={trigger}
        aria-haspopup="dialog"
        title="查找文字、按行定位和复制选段"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (owner === scope()) set({ owner, value: source })
        }}
      >
        <BookOpenText size={15} />
        展开阅读
      </button>
      {snapshot &&
        valid &&
        createPortal(
          <Modal title={snapshot.value.name} extra="lytr-dialog" wide close={close}>
            <Suspense fallback={<Spinner />}>
              <Reader source={snapshot.value} close={close} />
            </Suspense>
          </Modal>,
          document.body,
        )}
    </>
  )
}
