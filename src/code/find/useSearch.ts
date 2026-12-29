import { useEffect, useRef, useState } from 'react'
import type { CodeWorkspace } from '../workspace'
import { ensureTab, prepareReplacement, type Preview, type Replacement, type Selection } from './replace'
import { PAGE_SIZE, SearchSession, type Hit, type Progress, type SearchResult } from './scan'
import type { SearchSpec } from './text'

export type SearchFocus = { lease: string; replace: boolean; query: string }
type Open = (path: string, line: number, column: number, length: number, expected: string) => void
type Page = {
  session: SearchSession
  result: SearchResult
  first: number
  rows: Hit[]
}
type Action = 'search' | 'jump' | 'review'

export function useProjectSearch(workspace: CodeWorkspace, open: Open, focus?: SearchFocus) {
  const [spec, change] = useState<SearchSpec>({
    query: '',
    path: '',
    extensions: '',
    matchCase: true,
    whole: false,
  })
  const [value, replace] = useState('')
  const [expanded, expand] = useState(false)
  const [view, show] = useState<Page>()
  const [cursor, point] = useState(-1)
  const [selection, select] = useState<Selection>(new Map())
  const [preview, present] = useState<Preview>()
  const [progress, report] = useState<Progress>()
  const [busy, wait] = useState<Action>()
  const [error, issue] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = null
    },
    [],
  )

  function cancel() {
    pending.current?.abort()
    pending.current = null
    wait(undefined)
    report(undefined)
  }
  function reset() {
    cancel()
    point(-1)
    show(undefined)
    select(new Map())
    present(undefined)
    issue('')
  }
  function edit(next: Partial<SearchSpec>) {
    reset()
    change((s) => ({ ...s, ...next }))
  }
  useEffect(() => {
    if (!focus || focus.lease !== workspace.project?.lease) return
    if (focus.replace) expand(true)
    if (focus.query && focus.query !== spec.query) edit({ query: focus.query })
  }, [focus])

  async function run(kind: Action, work: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return
    const controller = (pending.current = new AbortController())
    wait(kind)
    issue('')
    try {
      await work(controller.signal)
    } catch (e) {
      if (!controller.signal.aborted) issue(e instanceof Error ? e.message : '未能完成操作，请重新查找。')
    } finally {
      if (pending.current === controller) {
        pending.current = null
        wait(undefined)
        report(undefined)
      }
    }
  }

  function search(continuing = false) {
    if (!spec.query || pending.current) return
    const old = continuing ? view : undefined
    if (!old) reset()
    void run('search', async (signal) => {
      const session = old?.session ?? (await SearchSession.begin(workspace, spec, signal))
      const result = await session.scan(
        signal,
        (next) => {
          if (!signal.aborted) report(next)
        },
        old?.result,
      )
      const first = !old
        ? 0
        : result.total > old.result.total
          ? Math.floor(old.result.total / PAGE_SIZE) * PAGE_SIZE
          : old.first
      const rows = await session.page(result, first, signal)
      session.check(signal)
      point(-1)
      show({ session, result, first, rows })
    })
  }

  function go(index: number, locate = false) {
    if (!view || !Number.isInteger(index) || index < 0 || index >= view.result.total) return
    void run('jump', async (signal) => {
      const { session, result } = view
      const first = Math.floor(index / PAGE_SIZE) * PAGE_SIZE
      const rows = first === view.first ? view.rows : await session.page(result, first, signal)
      session.check(signal)
      const row = rows[index - first]
      if (!row) throw Error('定位已过期，请重新查找。')
      if (locate) {
        const text = await session.text(row.file, signal)
        session.check(signal)
        ensureTab(workspace, row.file)
        open(row.file.path, row.line, row.column, row.to - row.from, text)
      }
      if (first !== view.first) show({ ...view, first, rows })
      point(index)
    })
  }
  function step(by: number) {
    if (!view?.result.total) return
    const n = view.result.total
    go(cursor < 0 ? (by < 0 ? n - 1 : view.first) : (cursor + by + n) % n, true)
  }
  function review() {
    if (!view) return
    void run('review', async (signal) => {
      const result = await prepareReplacement(view.session, view.result, selection, value, signal)
      view.session.check(signal)
      present(result)
    })
  }
  function applied(row: Replacement) {
    reset()
    open(row.change.path, row.line, row.column, value.length, row.change.text)
  }
  function editValue(text: string) {
    if (pending.current) return
    issue('')
    replace(text)
  }
  return {
    spec,
    edit,
    value,
    editValue,
    expanded,
    expand,
    view,
    cursor,
    point,
    selection,
    select,
    preview,
    close: () => present(undefined),
    progress,
    busy,
    error,
    issue,
    cancel,
    search,
    go,
    step,
    review,
    applied,
  }
}
