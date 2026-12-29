import { useCallback, useEffect, useRef, useState } from 'react'
import { scope, useStoreStatus } from '../core/app'
import { copyText } from '../core/clipboard'
import type { ChatEntry } from '../core/types'
import { readPublic } from '../platform'
import { acceptCheck, currentEntry } from './selection'
import { requestedIds, verifyDois, type Lookup } from './verify'

export function useChecks(threadId: string, entry: ChatEntry, close: () => void) {
  const [owner] = useState(scope)
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState<string[]>()
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState<{ total: number; done: number }>()
  const [checks, setChecks] = useState(new Map<string, Lookup>())
  const active = useRef(true)
  const stop = useRef<AbortController | undefined>(undefined)
  const exit = useRef(close)
  exit.current = close
  const validate = useCallback(() => {
    if (!active.current) throw Error('已离开当前回答。')
    return currentEntry(owner, threadId, entry)
  }, [owner, threadId, entry])
  useEffect(() => {
    active.current = true
    function leave() {
      active.current = false
      stop.current?.abort()
      exit.current()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    const off = useStoreStatus.subscribe((s) => {
      if (s.scope !== owner || !s.ready) leave()
    })
    return () => {
      off()
      window.removeEventListener('lingyuan:scope-leave', leave)
      active.current = false
      stop.current?.abort()
    }
  }, [owner])
  function report(e: unknown) {
    if (active.current) setNote(e instanceof Error ? e.message : '操作未完成。')
  }
  function discard(doi: string) {
    setChecks((prev) => {
      const next = new Map(prev)
      next.delete(doi)
      return next
    })
    setNote('')
  }
  async function copy(value: string, message: string) {
    try {
      validate()
      await copyText(value)
      if (active.current) setNote(message)
    } catch (e) {
      report(e)
    }
  }
  async function apply(doi: string, result?: Extract<Lookup, { status: 'received' }>) {
    if (saving || stop.current) return
    setSaving(true)
    try {
      validate()
      await acceptCheck(owner, threadId, entry, doi, result)
      if (active.current) {
        discard(doi)
        setNote(result ? '已在本机采用该题录。' : '已恢复之前的题录状态。')
      }
    } catch (e) {
      report(e)
    } finally {
      if (active.current) setSaving(false)
    }
  }
  function request(ids: string[]) {
    if (stop.current || saving) return
    try {
      validate()
      setConfirm(requestedIds(ids))
      setNote('')
    } catch (e) {
      report(e)
    }
  }
  async function begin() {
    if (!confirm || stop.current || saving) return
    const controller = new AbortController()
    const ids = confirm
    let done = 0,
      failed = 0
    stop.current = controller
    setConfirm(undefined)
    setProgress({ total: ids.length, done })
    try {
      validate()
      await verifyDois(
        ids,
        (url, signal) => {
          validate()
          return readPublic(url, signal)
        },
        controller.signal,
        (doi, state) => {
          if (!active.current || controller.signal.aborted) return
          validate()
          setChecks((prev) => new Map(prev).set(doi, state))
          if (state.status !== 'working') {
            done++
            if (state.status === 'failed') failed++
            setProgress({ total: ids.length, done })
          }
        },
      )
      if (active.current)
        setNote(
          failed === ids.length
            ? '本批未取得可核对的记录。'
            : '已返回 ' +
                (done - failed) +
                ' 条，请逐条查看。' +
                (failed ? '另有 ' + failed + ' 条失败。' : ''),
        )
    } catch (e) {
      if (active.current && controller.signal.aborted)
        setNote('已停止。已处理 ' + done + ' 条，结果保留在列表中。')
      else report(e)
    } finally {
      if (stop.current === controller) stop.current = undefined
      if (active.current) {
        setProgress(undefined)
        setChecks((prev) => new Map([...prev].filter(([, state]) => state.status !== 'working')))
      }
    }
  }
  return {
    owner,
    validate,
    checks,
    locked: saving || !!progress,
    saving,
    progress,
    note,
    setNote,
    report,
    confirm,
    copy,
    apply,
    discard,
    begin,
    request,
    cancel: () => setConfirm(undefined),
    abort: () => stop.current?.abort(),
  }
}
