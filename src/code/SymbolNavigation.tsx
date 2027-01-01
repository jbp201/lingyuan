import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, X } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { CompilerSession } from './compiler/client'
import { supported, spotKey, type SymbolMode, type Symbols, type SymbolSpot } from './compiler/protocol'
import type { CodeWorkspace, CodeState, BufferTab } from './workspace'
import { verifySpot } from './compiler/saved-symbol'

type Place = { path: string; line: number; column: number; length?: number }
type Open = (path: string, line?: number, column?: number, length?: number, expected?: string) => void
export interface SymbolRequest {
  source?: BufferTab
  point: Place
  initial: SymbolMode
  seed?: string
  compiler: CompilerSession
  lease: string
}
type Trail = { result: Symbols; index: number; text: Map<string, string> }
const tail = (rows: Place[], item: Place | undefined) => (item ? [...rows.slice(-49), item] : rows)

export function useSymbolNavigation(
  workspace: CodeWorkspace,
  state: CodeState,
  open: Open,
  compiler: () => CompilerSession,
) {
  const [dialog, show] = useState<SymbolRequest>()
  const [past, behind] = useState<Place[]>([])
  const [future, ahead] = useState<Place[]>([])
  const [trail, store] = useState<Trail>()
  const verifying = useRef<AbortController | undefined>(undefined)
  const cancelStep = () => verifying.current?.abort()
  useLayoutEffect(() => cancelStep, [workspace, state.project?.lease, trail, dialog])
  const active = workspace.active
  const hasSources = useMemo(() => state.files.some((file) => supported(file.path)), [state.files])
  const hasCode = hasSources || state.tabs.some((tab) => supported(tab.path))
  const supportedFile = !!active && supported(active.path)
  const enabled = hasCode && !state.running && !state.writing
  function here(): Place | undefined {
    if (!active) return
    const range = workspace.codeSelection
    return {
      path: active.path,
      line: range?.fromLine ?? 1,
      column: range?.fromColumn ?? 1,
      length: range && range.fromLine === range.toLine ? range.text.length : 0,
    }
  }
  function launch(mode: SymbolMode = 'outline', seed?: string, point?: Place) {
    if (!enabled) return
    cancelStep()
    const source = supportedFile ? active : undefined
    if (point && point.path !== source?.path) return
    show({
      source,
      point: point ?? here() ?? { path: '', line: 1, column: 1 },
      initial: source ? mode : 'project',
      seed: seed?.trim().slice(0, 160),
      compiler: compiler(),
      lease: state.project!.lease,
    })
  }
  function go(spot: SymbolSpot, result: Symbols, text: Map<string, string>) {
    const origin = here()
    if (
      !origin ||
      origin.path !== spot.path ||
      origin.line !== spot.line ||
      origin.column !== spot.column ||
      origin.length !== spot.length
    ) {
      behind(tail(past, origin))
      ahead([])
    }
    if (
      (result.mode === 'references' || result.mode === 'definition' || result.mode === 'implementation') &&
      result.rows.length > 1
    ) {
      const index = result.rows.findIndex((row) => spotKey(row) === spotKey(spot))
      store({ result, index: Math.max(0, index), text })
    } else store(undefined)
    show(undefined)
    open(spot.path, spot.line, spot.column, spot.length, text.get(spot.path))
  }
  function back() {
    cancelStep()
    const prior = past.at(-1)
    if (!prior) return
    behind(past.slice(0, -1))
    ahead(tail(future, here()))
    open(prior.path, prior.line, prior.column, prior.length)
  }
  function forward() {
    cancelStep()
    const next = future.at(-1)
    if (!next) return
    ahead(future.slice(0, -1))
    behind(tail(past, here()))
    open(next.path, next.line, next.column, next.length)
  }
  function step(delta: number) {
    if (!trail) return
    cancelStep()
    const rows = trail.result.rows
    const index = (trail.index + delta + rows.length) % rows.length
    const row = rows[index]
    const locate = () => {
      store({ ...trail, index })
      open(row.path, row.line, row.column, row.length, trail.text.get(row.path))
    }
    if (!row.savedVersion) return locate()
    if (!state.project) return
    const control = (verifying.current = new AbortController())
    void verifySpot(workspace, state.project.lease, row, control.signal).then(
      () => {
        if (!control.signal.aborted && workspace.active === active) locate()
      },
      (reason) => {
        if (control.signal.aborted) return
        store(undefined)
        workspace.notice(reason)
      },
    )
  }
  useEffect(() => {
    if (!trail) return
    if (state.tabs.some((tab) => trail.text.has(tab.path) && trail.text.get(tab.path) !== tab.text))
      store(undefined)
  }, [trail, state.tabs])
  function handle(event: KeyboardEvent) {
    if (event.target instanceof Element && event.target.closest('.lyc-assistant,input,textarea,select'))
      return false
    const key = event.key.toLowerCase(),
      ctrl = event.ctrlKey || event.metaKey
    if (event.altKey && !ctrl && key === 'arrowleft' && past.length) back()
    else if (event.altKey && !ctrl && key === 'arrowright' && future.length) forward()
    else if (key === 'f4' && trail && !event.altKey && !ctrl) step(event.shiftKey ? -1 : 1)
    else if (!enabled) return false
    else if (key === 'o' && ctrl && event.shiftKey && !event.altKey) launch('outline')
    else if (key === 'o' && ctrl && event.altKey) launch('project')
    else if (supportedFile && key === 'f12' && !event.shiftKey && ctrl && !event.altKey)
      launch('implementation')
    else if (supportedFile && key === 'f12' && !event.shiftKey && !ctrl && event.altKey) launch('hover')
    else if (!supportedFile || ctrl || event.altKey) return false
    else if (key === 'f12') launch(event.shiftKey ? 'references' : 'definition')
    else if (key === 'f2' && !event.shiftKey) launch('rename')
    else return false
    return true
  }
  const clear = () => {
    store(undefined)
    behind([])
    ahead([])
  }
  return {
    dialog,
    enabled,
    hasCode,
    launch,
    handle,
    go,
    past,
    future,
    trail,
    step,
    back,
    forward,
    clear,
    close: () => show(undefined),
  }
}
export function SymbolBar({ nav }: { nav: ReturnType<typeof useSymbolNavigation> }) {
  const { past, future, trail } = nav
  const prior = past.at(-1) ?? future.at(-1)
  if (!prior && !trail) return null
  return (
    <div className="lyc-nav-trail">
      <IconButton
        label="返回上一位置"
        size={15}
        icon={ArrowLeft}
        disabled={!past.length}
        onClick={nav.back}
      />
      <IconButton
        label="前进到下一位置"
        size={15}
        icon={ArrowRight}
        disabled={!future.length}
        onClick={nav.forward}
      />
      {trail ? (
        <>
          <button
            className="lyc-trail-label"
            title="重新分析当前符号"
            onClick={() => nav.launch(trail.result.mode)}
          >
            <span>{trail.result.name}</span>
            <small>
              {trail.result.mode === 'references'
                ? '引用'
                : trail.result.mode === 'implementation'
                  ? '实现'
                  : '定义'}{' '}
              {trail.index + 1} / {trail.result.rows.length}
            </small>
          </button>
          <IconButton label="上一处符号位置" size={15} icon={ArrowUp} onClick={() => nav.step(-1)} />
          <IconButton label="下一处符号位置" size={15} icon={ArrowDown} onClick={() => nav.step(1)} />
        </>
      ) : (
        prior && (
          <button
            className="lyc-trail-label"
            title={prior.path + ' · Alt+方向键'}
            onClick={past.length ? nav.back : nav.forward}
          >
            <span>{prior.path}</span>
            <small>
              L{prior.line}:{prior.column}
            </small>
          </button>
        )
      )}
      <IconButton label="清除符号导航历史" size={14} icon={X} onClick={nav.clear} />
    </div>
  )
}
