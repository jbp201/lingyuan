import { useEffect, useRef, useState } from 'react'
import { errorText } from '../model'

export function useTask() {
  const active = useRef<AbortController | undefined>(undefined)
  const [progress, set] = useState('')
  const [error, fail] = useState('')
  const stop = () => active.current?.abort()
  useEffect(() => {
    window.addEventListener('lingyuan:scope-leave', stop)
    window.addEventListener('lingyuan:sign-out', stop)
    return () => {
      stop()
      window.removeEventListener('lingyuan:scope-leave', stop)
      window.removeEventListener('lingyuan:sign-out', stop)
    }
  }, [])
  async function run(
    title: string,
    task: (signal: AbortSignal, step: (s: string) => void) => Promise<void>,
  ) {
    if (active.current) return
    const controller = (active.current = new AbortController())
    fail('')
    set(title)
    try {
      await task(controller.signal, (s) => {
        if (!controller.signal.aborted) set(s)
      })
    } catch (e) {
      if (!controller.signal.aborted) fail(errorText(e))
    } finally {
      if (active.current === controller) {
        active.current = undefined
        set('')
      }
    }
  }
  return { run, progress, busy: !!progress, error, fail, stop }
}
