import { scope, useStoreStatus } from '../core/app'

export interface PdfWork {
  id: string
  title: string
  kind: 'pdf'
  pageCount: number
  warnings?: string[]
}

/** Capture the initiating workspace. A switch can start before the store
 * publishes its new scope, or leave and return while a font is loading. */
function watch(owner: string, caller: AbortSignal) {
  caller.throwIfAborted()
  const local = new AbortController()
  const stop = () => local.abort(caller.reason)
  const changed = () => local.abort(new Error('本机工作区已切换，PDF 交付已停止。'))
  const check = () => {
    if (!owner || scope() !== owner) changed()
    local.signal.throwIfAborted()
  }
  check()
  const unsubscribe = useStoreStatus.subscribe((next, previous) => {
    if (next.scope !== owner || (previous.ready && !next.ready)) changed()
  })
  window.addEventListener('lingyuan:scope-leave', changed)
  caller.addEventListener('abort', stop, { once: true })
  return {
    signal: local.signal,
    check,
    close() {
      unsubscribe()
      caller.removeEventListener('abort', stop)
      window.removeEventListener('lingyuan:scope-leave', changed)
    },
  }
}

/** Produce a normal Studio PDF attachment. Never publish a placeholder work
 * while the typefaces, pages or file are still being prepared. */
export async function makePdfWork(
  title: string,
  markdown: string,
  owner: string,
  signal: AbortSignal,
): Promise<PdfWork> {
  const job = watch(owner, signal)
  let rollback: (() => Promise<void>) | undefined
  try {
    const { preparePdf } = await import('./print/prepare')
    job.check()
    const product = await preparePdf(title, markdown, job.signal)
    job.check()
    const { createWork, removeWork } = await import('../studio/library')
    job.check()
    const saved = await createWork(product.title, product.content, owner, {
      bytes: product.bytes,
      duplicateOnConflict: true,
    })
    // createWork commits the work, summary and bytes in one transaction.
    // If cancellation arrived during that final await, remove only our new
    // id in the original scope before rejecting; never delete by display name.
    rollback = () => removeWork(saved.id, owner)
    job.check()
    return {
      id: saved.id,
      title: saved.title,
      kind: 'pdf',
      pageCount: product.pages,
      ...(product.warnings.length ? { warnings: product.warnings } : {}),
    }
  } catch (error) {
    if (rollback) {
      try {
        await rollback()
      } catch {
        throw new Error('PDF 交付已停止，但未能清理新副本。请回原工作区的科研办公核对最近作品。')
      }
    }
    job.signal.throwIfAborted()
    throw error
  } finally {
    job.close()
  }
}
