import { useEffect, useRef, type RefObject } from 'react'
import { safeError, scope, short, toast, ui, useStoreStatus } from '../../core/app'
import { useCode } from '../../core/workspace'
import { reserveTerminalDraft } from './draft'
import type { CodeWorkspace } from '../workspace'
import type { TerminalDock } from './contracts'

type Destination = NonNullable<Awaited<ReturnType<typeof reserveTerminalDraft>>>
type Pending = { ticket: string; expires: number; destination?: Destination }

export function useTerminalQuote(
  workspace: CodeWorkspace,
  main: RefObject<HTMLDivElement | null>,
  api: TerminalDock | undefined,
  lease: string,
  shown: boolean,
) {
  const visible = useRef(shown)
  visible.current = shown
  useEffect(() => {
    if (!api?.onQuote || !lease) return
    const owner = scope()
    let pending: Pending | undefined,
      live = true
    const current = () => {
      const code = useCode.getState()
      const page = ui()
      const host = main.current
      return (
        live &&
        useStoreStatus.getState().ready &&
        owner === scope() &&
        owner === code.owner &&
        code.workspace === workspace &&
        workspace.project?.lease === lease &&
        workspace.project.kind === 'desktop' &&
        !workspace.getState().opening &&
        page.page === 'code' &&
        !page.activeDialog &&
        !document.hidden &&
        !!host?.getClientRects().length &&
        !host.closest('[inert]') &&
        !document.querySelector('dialog[open]')
      )
    }
    const off = api.onQuote(lease, async (event) => {
      if (event.kind === 'drop') {
        if (pending?.ticket === event.ticket) pending = undefined
        return
      }
      if (!current() || Date.now() >= event.expires) return
      if (event.kind === 'prepare') {
        if (!visible.current) return
        const next: Pending = { ticket: event.ticket, expires: event.expires }
        pending = next
        try {
          const destination = await reserveTerminalDraft(workspace.assertCurrent(lease))
          if (next !== pending || !current() || !visible.current || Date.now() >= event.expires) return
          next.destination = destination
          return destination?.target
        } catch {
          return
        }
      }
      const saved = pending
      pending = undefined
      if (!saved?.destination || saved.ticket !== event.ticket || saved.expires !== event.expires) return
      const draft = saved.destination
      try {
        await workspace.checkFolder()
        if (!current()) return
        if (Date.now() >= saved.expires) throw Error('选区核对已过期，未加入草稿。')
        const project = workspace.assertCurrent(lease)
        const title = draft.append(event.text)
        const caption = draft.target.startsWith('current') ? short(title || '', 28) || '当前对话' : '新对话'
        toast('已加入 ' + short(project.name, 20) + ' · ' + caption + ' 的草稿，尚未发送。')
      } catch (error) {
        if (current()) toast('未加入终端选区。' + safeError(error), 'alert')
      }
    })
    const release = () => {
      live = false
      pending = undefined
      off()
    }
    window.addEventListener('lingyuan:scope-leave', release)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', release)
      release()
    }
  }, [api, lease, workspace, main])
}
