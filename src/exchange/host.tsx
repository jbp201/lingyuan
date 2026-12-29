import { lazy, Suspense } from 'react'
import { create } from 'zustand'
import { scope } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'

export type Launch = { owner: string; key: string } & ({ work: string } | { file: File })
const useWindow = create<{ open?: Launch }>(() => ({}))
export function reviewPaper(work: string) {
  useWindow.setState({ open: { owner: scope(), key: crypto.randomUUID(), work } })
}
export function reviewFile(file: File) {
  useWindow.setState({ open: { owner: scope(), key: crypto.randomUUID(), file } })
}
const close = () => useWindow.setState({ open: undefined })
window.addEventListener('lingyuan:scope-leave', close)
window.addEventListener('lingyuan:sign-out', close)
const Panel = lazy(() => import('./Panel'))
export function ExchangeHost() {
  const target = useWindow((s) => s.open)
  if (!target || target.owner !== scope()) return null
  return (
    <Suspense
      fallback={
        <Modal title="正在准备本机资料" close={close} small>
          <Spinner />
        </Modal>
      }
    >
      <Panel key={target.key} request={target} close={close} />
    </Suspense>
  )
}
