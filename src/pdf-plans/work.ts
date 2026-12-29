import { useEffect, useRef, useState } from 'react'
import { safeError, scope, useStoreStatus } from '../core/app'

export type Job = { label: string; current?: number; total?: number; canCancel: boolean }
export type Task = {
  owner: string
  signal: AbortSignal
  check: () => void
  report: (label: string, current?: number, total?: number, canCancel?: boolean) => void
}
export type Start = (
  label: string,
  action: (task: Task) => Promise<void>,
  cancelText?: string,
) => Promise<void>

export function assertOwner(owner: string) {
  if (!owner || scope() !== owner || !useStoreStatus.getState().ready)
    throw Error('本机工作区已切换，请重新打开。')
}
export function useWork(close: () => void) {
  const [owner] = useState(scope)
  const [job, update] = useState<Job>()
  const [notice, tell] = useState('')
  const [problem, fail] = useState('')
  const mounted = useRef(true)
  const current = useRef<AbortController | undefined>(undefined)
  const exit = useRef(close)
  exit.current = close
  useEffect(() => {
    mounted.current = true
    function leave() {
      mounted.current = false
      current.current?.abort()
      exit.current()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    const off = useStoreStatus.subscribe((s) => {
      if (s.scope !== owner || !s.ready) leave()
    })
    return () => {
      off()
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
      mounted.current = false
      current.current?.abort()
    }
  }, [owner])

  const clear = () => {
    tell('')
    fail('')
  }
  const start: Start = async (label, action, cancelText = '已停止，原文件和先前的编排保留。') => {
    if (current.current || !mounted.current) return
    const controller = new AbortController()
    current.current = controller
    const signal = controller.signal
    const visible = () => mounted.current && current.current === controller && scope() === owner
    const check = () => {
      signal.throwIfAborted()
      assertOwner(owner)
      if (!visible()) throw Error('页面已关闭。')
    }
    const report: Task['report'] = (label, current, total, canCancel = true) => {
      if (visible() && !signal.aborted) update({ label, current, total, canCancel })
    }
    try {
      clear()
      check()
      report(label)
      await action({ owner, signal, check, report })
    } catch (e) {
      if (visible()) {
        const message = safeError(e)
        if (signal.aborted && (e === signal.reason || (e instanceof Error && e.name === 'AbortError')))
          tell(cancelText)
        else if (
          (e instanceof Error && (e.name === 'AbortError' || ('code' in e && e.code === 'CANCELLED'))) ||
          /取消保存|取消分享/.test(message)
        )
          tell('已取消。')
        else fail(message)
      }
    } finally {
      if (visible()) update(undefined)
      if (current.current === controller) current.current = undefined
    }
  }
  return {
    owner,
    job,
    notice,
    problem,
    clear,
    tell,
    fail,
    start,
    busy: !!job,
    cancel: () => {
      if (job?.canCancel) current.current?.abort()
    },
  }
}
