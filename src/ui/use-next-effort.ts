import { useLayoutEffect, useRef, useState } from 'react'
import type { Thinking, Route } from '../engine'
import type { Binding } from '../core/types'
import type { NextEffort } from '../core/runner'

// A temporary choice belongs to one mounted input, its current conversation
// and selected connection. Only a successfully submitted draft consumes it.
type Choice = NextEffort & { key: string }

export function useNextEffort(
  binding: Binding | undefined,
  route: Route | undefined,
  place: readonly (string | undefined)[],
) {
  const key = JSON.stringify([binding?.id, route?.model, route?.protocol, ...place])
  const [value, set] = useState<Choice>()
  const ref = useRef<Choice | undefined>(undefined)
  useLayoutEffect(() => {
    if (ref.current?.key !== key) {
      ref.current = undefined
      set(undefined)
    }
    return () => {
      ref.current = undefined
    }
  }, [key])
  const active = value?.key === key && value === ref.current ? value : undefined
  function choose(level?: Thinking) {
    const next: Choice | undefined =
      level && binding && route
        ? { key, bindingId: binding.id, level, valid: () => ref.current === next }
        : undefined
    ref.current = next
    set(next)
  }
  return {
    active,
    choose: binding && route ? choose : undefined,
    clear: () => choose(),
    consume: () => {
      if (active && ref.current === active) choose()
    },
  }
}
