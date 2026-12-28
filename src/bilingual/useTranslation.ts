import { useLayoutEffect, useRef, useState } from 'react'
import { scope, ui } from '../core/app'
import type { BilingualProps } from './contract'
import type { Library } from './library'
import type { Reading } from './model'
import { applyResults, ask, decode, type Plan, type Result } from './translation'

type Progress = { batch: number; total: number; completed: number; count: number }
type Run = { controller: AbortController; model: string; reason?: string }
export const modelKey = (props: BilingualProps) =>
  props.model && props.generate ? JSON.stringify([props.model.id, props.model.name]) : ''

export function useTranslation(props: BilingualProps, library: Library, done: (indices: number[]) => void) {
  const [progress, advance] = useState<Progress>()
  const [notice, show] = useState('')
  const active = useRef<Run | undefined>(undefined)
  const mounted = useRef(false)
  const latest = useRef(props)

  function stop(reason = '已停止翻译') {
    const run = active.current
    if (run && !run.controller.signal.aborted) {
      run.reason = reason
      run.controller.abort()
    }
  }
  useLayoutEffect(() => {
    latest.current = props
    if (active.current && modelKey(props) !== active.current.model) stop('模型已改变，已停止翻译')
  })
  useLayoutEffect(() => {
    mounted.current = true
    const hide = () => stop('应用已转到后台，已停止翻译')
    const leave = () => stop('账号已切换，已停止翻译')
    const visibility = () => {
      if (document.hidden) hide()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', hide)
    window.addEventListener('lingyuan:flush', hide)
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    return () => {
      mounted.current = false
      stop()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('lingyuan:flush', hide)
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [])

  // This is only entered by the explicit confirmation button. No effect, retry timer, file import
  // or restored reading is allowed to launch a request.
  async function send(book: Reading, plan: Plan, approved: string) {
    if (active.current || !plan.batches.length || plan.problem || !mounted.current) return
    if (!approved || modelKey(latest.current) !== approved || library.get().book !== book) {
      show('内容或模型已变化，请重新预览。')
      return
    }
    const run: Run = { model: approved, controller: new AbortController() }
    active.current = run
    const signal = run.controller.signal
    const valid = () => {
      if (signal.aborted) return false
      if (
        !mounted.current ||
        !library.live ||
        scope() !== props.scope ||
        document.hidden ||
        ui().page !== 'bilingual' ||
        library.get().book?.id !== book.id ||
        modelKey(latest.current) !== approved
      ) {
        stop('已离开当前阅读或模型已变更，翻译已停止')
        return false
      }
      return true
    }
    let completed = 0,
      sent = 0,
      failures = 0
    const update = () => advance({ batch: sent, total: plan.batches.length, completed, count: plan.count })
    let status = ''
    update()
    show('')
    try {
      await library.flush()
      for (const batch of plan.batches) {
        if (!valid()) break
        sent++
        update()
        let results: Result[]
        try {
          const raw = await ask(latest.current.generate!, batch.prompt, signal)
          if (!valid()) break
          results = decode(batch, raw)
        } catch {
          if (!valid()) break
          results = batch.records.map(({ index }) => ({
            index,
            failure: '模型请求未完成。请检查连接、模型设置和可用额度。',
          }))
        }
        const current = library.get().book!
        const translated = results.filter((r) => r.text).map((r) => r.index)
        completed += translated.length
        failures += results.length - translated.length
        library.update({ ...current, rows: applyResults(current.rows, results) })
        done(translated)
        update()
        await library.flush()
        // Avoid charging for later batches after a transport error or an unexpected response format.
        if (failures) break
      }
      status = failures
        ? `已译 ${completed} 段，${failures} 段需重试。后续批次已暂停。`
        : `已完成 ${completed} 段。模型译文请核对后使用。`
    } catch {
      status = '未能完成本机保存，后续请求已停止。请重试保存或先导出副本。'
    } finally {
      if (active.current === run) active.current = undefined
      if (mounted.current && library.live) {
        advance(undefined)
        show(
          signal.aborted
            ? `${run.reason}。已保留 ${completed} 段结果。${sent ? '已发出的请求可能计费。' : ''}`
            : status,
        )
      }
    }
  }
  return { progress, notice, show, send, stop }
}
