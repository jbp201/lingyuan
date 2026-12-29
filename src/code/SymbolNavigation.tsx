import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, CheckCheck, RotateCcw, RotateCw, X } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { CompilerSession } from './compiler/client'
import { supported, spotKey, type SymbolMode, type Symbols, type SymbolSpot } from './compiler/protocol'
import type { CodeWorkspace, CodeState, BufferTab } from './workspace'
import { dirty } from './workspace'
import type { Review } from './Review'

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
  function launch(mode: SymbolMode = 'outline', seed?: string) {
    if (!enabled) return
    const source = supportedFile ? active : undefined
    show({
      source,
      point: here() ?? { path: '', line: 1, column: 1 },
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
    if ((result.mode === 'references' || result.mode === 'definition') && result.rows.length > 1) {
      const index = result.rows.findIndex((row) => spotKey(row) === spotKey(spot))
      store({ result, index: Math.max(0, index), text })
    } else store(undefined)
    show(undefined)
    open(spot.path, spot.line, spot.column, spot.length, text.get(spot.path))
  }
  function back() {
    const prior = past.at(-1)
    if (!prior) return
    behind(past.slice(0, -1))
    ahead(tail(future, here()))
    open(prior.path, prior.line, prior.column, prior.length)
  }
  function forward() {
    const next = future.at(-1)
    if (!next) return
    ahead(future.slice(0, -1))
    behind(tail(past, here()))
    open(next.path, next.line, next.column, next.length)
  }
  function step(delta: number) {
    if (!trail) return
    const rows = trail.result.rows
    const index = (trail.index + delta + rows.length) % rows.length
    const row = rows[index]
    store({ ...trail, index })
    open(row.path, row.line, row.column, row.length, trail.text.get(row.path))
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
              {trail.result.mode === 'references' ? '引用' : '定义'} {trail.index + 1} /{' '}
              {trail.result.rows.length}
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

export function useRenameReview(workspace: CodeWorkspace, review: (input: Review) => void) {
  const [busy, working] = useState(false)
  const pending = useRef(false)
  const reviewFiles = useCallback(async () => {
    const { rename: batch, tabs, project } = workspace.getState()
    if (!batch || pending.current) return
    pending.current = true
    working(true)
    try {
      const plan = await workspace.prepareRename()
      if (workspace.getState().rename !== batch || workspace.getState().tabs !== tabs) {
        await workspace.discard(plan)
        throw new Error('相关文件已更新，请重新审阅。')
      }
      review({ plan, editor: true, rename: true })
    } catch (error) {
      if (project === workspace.project) workspace.notice(error)
    } finally {
      working(false)
      pending.current = false
    }
  }, [workspace, review])
  return { busy, reviewFiles }
}
export function RenameBanner({
  workspace,
  state,
  busy,
  reviewFiles,
}: {
  workspace: CodeWorkspace
  state: CodeState
} & ReturnType<typeof useRenameReview>) {
  const batch = state.rename
  const waiting = busy || state.writing || state.running
  if (!batch)
    return state.undoneRename ? (
      <div className="lyc-rename-banner lyc-redo-banner" role="status">
        <div>
          <strong title={state.undoneRename.title}>已撤销{state.undoneRename.title}</strong>
        </div>
        <button
          className="lyc-button"
          disabled={waiting}
          onClick={() => void workspace.redoRename().catch((reason) => workspace.notice(reason))}
        >
          <RotateCw />
          重做重命名
        </button>
        <IconButton icon={X} label="结束本次重做" onClick={() => workspace.forgetRename()} size={15} />
      </div>
    ) : null
  const canRevert = workspace.canRevertRename()
  const unsaved = state.tabs.filter(
    (tab) => dirty(tab) && batch.entries.some((row) => row.next.path === tab.path),
  ).length
  return (
    <div className="lyc-rename-banner" role="status">
      <div>
        <strong title={batch.title}>{batch.title}</strong>
        <span>
          {batch.entries.length} 个文件 · {batch.count} 处 · {unsaved ? '草稿未写入' : '与已保存版本一致'}
        </span>
        {!canRevert && <small>草稿有后续编辑，已停用整批撤销。</small>}
      </div>
      <button
        className="lyc-button"
        disabled={waiting || !canRevert}
        onClick={() => {
          try {
            workspace.revertRename()
          } catch (e) {
            workspace.notice(e)
          }
        }}
      >
        <RotateCcw />
        撤销重命名
      </button>
      <button
        className="lyc-button lyc-primary"
        disabled={waiting || !unsaved}
        onClick={() => void reviewFiles()}
      >
        <CheckCheck />
        审阅并保存
      </button>
      <IconButton
        icon={X}
        label="保留草稿并结束本次重命名"
        disabled={waiting}
        onClick={() => workspace.forgetRename()}
        size={15}
      />
    </div>
  )
}
