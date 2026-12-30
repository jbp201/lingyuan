import { useEffect, useState, useSyncExternalStore } from 'react'
import { scope, threadById, ui, useStoreStatus } from '../../../core/app'
import { useCode } from '../../../core/workspace'
import { isDesktop } from '../../../platform'

const noChanges = () => () => {}
const saved = 'unopened'
type Head = { lease: string; name: string | null; error?: boolean }
export function useRepositoryLabel(folder: string, id?: string) {
  const owner = useStoreStatus((s) => (s.ready ? s.scope : undefined))
  const code = useCode((s) => (isDesktop && owner && s.owner === owner ? s.workspace : null))
  const listen = code?.subscribe ?? noChanges
  const lease = useSyncExternalStore(listen, () => {
    if (!code) return
    const state = code.getState()
    if (state.project?.id === folder)
      return state.project.kind === 'desktop' && !state.opening ? state.project.lease : undefined
    if (state.desktopFolders.some((row) => row.id === folder)) return saved
  })
  const check = useSyncExternalStore(listen, () =>
    lease && lease !== saved ? code?.getState().repositoryCheck : undefined,
  )
  const drafts = useSyncExternalStore(listen, () => lease && lease !== saved && code?.getContext().dirty)
  const [label, remember] = useState<Head>()
  useEffect(() => {
    if (!code || !lease || lease === saved || !owner) return
    let current = true,
      sequence = 0,
      last = -1000
    let timer: number | undefined
    const active = () => {
      if (
        !current ||
        document.hidden ||
        !document.hasFocus() ||
        scope() !== owner ||
        useCode.getState().workspace !== code
      )
        return false
      const state = code.getState()
      if (state.opening || state.writing || state.running || state.project?.lease !== lease) return false
      const view = ui()
      if (!id) return view.page === 'home' && !view.thread && view.nextWorkspace?.id === folder
      const thread = threadById(id)
      return (
        view.page === 'thread' &&
        view.thread === id &&
        !!thread &&
        !thread.origin &&
        thread.workspace?.id === folder
      )
    }
    const cancel = () => {
      sequence++
      clearTimeout(timer)
    }
    const refresh = () => {
      cancel()
      if (!current || document.hidden) return
      const ticket = sequence
      timer = window.setTimeout(
        async () => {
          if (!active() || sequence !== ticket) return
          last = performance.now()
          try {
            const name = await code.repositoryHead(lease)
            if (active() && sequence === ticket) remember({ lease, name })
          } catch {
            if (active() && sequence === ticket) remember({ lease, name: null, error: true })
          }
        },
        Math.max(110, last + 800 - performance.now()),
      )
    }
    const busy = () => code.getState().writing || code.getState().running
    let working = busy(),
      snapshot = code.getState().repositoryCheck
    const stop = code.subscribe(() => {
      const now = busy()
      const next = code.getState().repositoryCheck
      const reread = (working && !now) || (!!next && snapshot !== next)
      if (!working && now) cancel()
      working = now
      snapshot = next
      if (reread) refresh()
    })
    window.addEventListener('focus', refresh)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', refresh)
    refresh()
    return () => {
      current = false
      cancel()
      stop()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [owner, code, lease, folder, id])
  if (!lease) return
  const head = label?.lease === lease ? label : undefined
  const name = head ? head.name : check?.branch
  const sample = name && check?.branch === name ? check : undefined
  const status = sample ? (sample.modified ? 'modified' : 'clean') : 'unknown'
  const caption =
    status === 'modified' ? '有改动' : status === 'clean' ? (drafts ? '仅草稿' : '无改动') : '未核对'
  const time = sample
    ? new Date(sample.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    : ''
  const description =
    lease === saved
      ? '打开关联项目后查看 Git 仓库'
      : name
        ? (name.startsWith('游离 · ') ? '' : '当前分支 ') +
          name +
          ' · ' +
          (sample
            ? time + ' 核对，保存版' + (sample.modified ? '有未提交改动' : '无未提交改动')
            : '尚未核对变更，打开仓库查看')
        : head?.error
          ? '当前分支未能核对，打开仓库查看'
          : head
            ? '当前目录没有 Git 仓库，打开后可初始化'
            : '打开项目 Git 仓库'
  // Keep the identifying tail visible even when the containing composer is narrow.
  const chars = Array.from(name || 'Git')
  return {
    branch: name,
    failed: head?.error,
    leading: chars.slice(0, -4).join(''),
    tail: chars.slice(-4).join(''),
    drafts,
    status,
    caption,
    description: description + (drafts ? ' · 另有未保存草稿' : '') + ' · Ctrl+Shift+G',
  }
}
