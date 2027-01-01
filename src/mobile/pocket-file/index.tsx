import { lazy, Suspense, useCallback, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye } from 'lucide-react'
import { ui, useStoreStatus, useUI } from '../../core/app'
import { Modal, Spinner } from '../../ui/primitives'
import { previewName, type Format } from './format'
import './entry.css'

const View = lazy(() => import('./View'))

export type PocketProps = {
  file: File
  kind: Format
  caption: string
  closeBatch: () => void
}

export default function PocketFile({ disabled, ...props }: PocketProps & { disabled: boolean }) {
  const session = useStoreStatus()
  const [opened, open] = useState<{ file: File; session: typeof session; context: () => boolean }>()
  const [choosing, choose] = useState(false)
  const close = useCallback(() => {
    open(undefined)
    choose(false)
  }, [])

  function start() {
    const { page, thread, project, nextWorkspace } = ui()
    const context = () => {
      const now = ui()
      return (
        now.page === page &&
        now.thread === thread &&
        now.project === project &&
        now.nextWorkspace === nextWorkspace
      )
    }
    open({ file: props.file, session, context })
  }

  // Watch from the tap, including the initial lazy import. ShareDraft checks
  // the destination itself while the user chooses where the text should go.
  useLayoutEffect(() => {
    if (!opened) return
    if (disabled || opened.file !== props.file || opened.session !== session) return close()
    const check = () => {
      if (!choosing && !opened.context()) close()
    }
    const off = useUI.subscribe(check)
    check()
    window.addEventListener('lingyuan:sign-out', close)
    return () => {
      off()
      window.removeEventListener('lingyuan:sign-out', close)
    }
  }, [opened, disabled, props.file, session, choosing, close])
  return (
    <>
      <button
        className="btn ly-incoming-open"
        type="button"
        aria-haspopup="dialog"
        disabled={disabled || !session.ready}
        onClick={start}
      >
        <Eye size={17} aria-hidden />
        {previewName[props.kind]}
      </button>
      {opened &&
        opened.file === props.file &&
        opened.session === session &&
        !disabled &&
        createPortal(
          <Suspense
            fallback={
              <Modal title="正在打开文件" close={close}>
                <Spinner />
              </Modal>
            }
          >
            <View {...props} close={close} choose={choosing} ask={choose} />
          </Suspense>,
          document.body,
        )}
    </>
  )
}
