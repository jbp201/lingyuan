import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Element, Root } from 'hast'
import { ArrowUpRight } from 'lucide-react'
import { createStore, useStore, type StoreApi } from 'zustand'
import type { AuditEntry } from '../../engine/contracts'
import { scope, threadById, ui, useData, useStoreStatus, useUI, warn } from '../../core/app'
import { useCode } from '../../core/workspace'
import { useProjectChat } from '../../core/project-chat'
import { localAnswer } from './eligible'
import { position, verifiedPositions, verifyFile, type Position, type Proof } from './receipt'
import './links.css'

type Answer = {
  owner: string
  project: string
  thread: string
  entry: string
  text: string
  steps: AuditEntry[]
  stale: StoreApi<Map<string, string>>
}
type Match = { to: Position; proof: Proof; link: boolean; caption: string }
const detached = () => () => {}
const pending = new WeakMap<object, object>()

function live(source: Answer) {
  const screen = ui()
  if (
    !useStoreStatus.getState().ready ||
    scope() !== source.owner ||
    !(
      (screen.page === 'thread' && screen.thread === source.thread) ||
      (screen.page === 'code' && useProjectChat.getState().session?.active === source.thread)
    )
  )
    return
  const thread = threadById(source.thread)
  const answer = thread?.entries.find((m) => m.id === source.entry)
  if (
    thread?.workspace?.id === source.project &&
    answer &&
    answer.text === source.text &&
    answer.steps === source.steps &&
    localAnswer(thread, answer)
  )
    return thread
}

function Point({ source, match, children }: { source: Answer; match: Match; children: ReactNode }) {
  const { to, proof, link, caption } = match
  const { spot } = proof
  const owner = useStoreStatus((s) => (s.ready ? s.scope : undefined))
  const work = useCode((s) => (s.owner === source.owner ? s.workspace : null))
  const inFlight = useRef(false)
  const [busy, wait] = useState(false)
  const stale = useStore(source.stale, (invalid) => invalid.get(spot.path))
  const active = () => {
    if (
      !work ||
      work.project?.id !== source.project ||
      work.getState().opening ||
      work.getState().writing ||
      work.isDirty(spot.path)
    )
      return
    const tab = work.getState().tabs.find((item) => item.path === spot.path)
    if (tab && tab.base?.version !== spot.version) return
    return work.project.lease
  }
  const lease = useSyncExternalStore(work?.subscribe ?? detached, active)
  if (owner !== source.owner || !work || !lease || stale === lease || !live(source)) return <>{children}</>
  const open = async () => {
    const thread = live(source)
    if (
      !thread ||
      document.hidden ||
      inFlight.current ||
      active() !== lease ||
      useCode.getState().workspace !== work
    )
      return
    const checked = verifiedPositions(source.project, source.steps)(to)
    if (
      !checked ||
      checked.step !== proof.step ||
      checked.spot.version !== spot.version ||
      checked.spot.line !== spot.line ||
      checked.spot.column !== spot.column
    )
      return
    const signal = {}
    pending.set(work, signal)
    const cancel = () => {
      if (pending.get(work) === signal) pending.delete(work)
    }
    const start = ui()
    // Leave-and-return must invalidate a pending jump too, even if the
    // route and project later have the same ids again.
    const offScreen = useUI.subscribe((next) => {
      if (next.page !== start.page || next.thread !== start.thread || next.activeDialog) cancel()
    })
    const offEditor = work.subscribe(() => {
      if (active() !== lease) cancel()
    })
    const offData = useData.subscribe(() => {
      if (!live(source)) cancel()
    })
    const offChat =
      start.page === 'code'
        ? useProjectChat.subscribe((next) => {
            if (next.session?.active !== source.thread) cancel()
          })
        : undefined
    window.addEventListener('lingyuan:scope-leave', cancel)
    const hide = () => {
      if (document.hidden) cancel()
    }
    document.addEventListener('visibilitychange', hide)
    inFlight.current = true
    wait(true)
    const current = () =>
      pending.get(work) === signal &&
      useCode.getState().workspace === work &&
      useCode.getState().owner === source.owner &&
      active() === lease &&
      !!live(source)
    try {
      const [{ jump }, { remember }] = await Promise.all([import('../lookup/jump'), import('./Return')])
      if (!current()) return
      await jump(thread, source.entry, checked.spot, {
        workspace: work,
        current,
        verify: (file) => verifyFile(file, checked),
        opened: () =>
          remember({
            owner: source.owner,
            lease,
            project: source.project,
            path: spot.path,
            thread: source.thread,
            entry: source.entry,
          }),
      })
    } catch (error) {
      if (current()) {
        // Other references to this saved file in the same reply are
        // equally stale. Their original Markdown remains readable.
        source.stale.setState((prior) => new Map(prior).set(spot.path, lease), true)
        warn(error)
      }
    } finally {
      offScreen()
      offEditor()
      offData()
      offChat?.()
      window.removeEventListener('lingyuan:scope-leave', cancel)
      document.removeEventListener('visibilitychange', hide)
      cancel()
      inFlight.current = false
      wait(false)
    }
  }
  const line = to.line === to.end ? '第 ' + to.line + ' 行' : '第 ' + to.line + ' 至 ' + to.end + ' 行'
  const label = '在编程台打开 ' + spot.path + ' · ' + line + (to.column ? '第 ' + to.column + ' 列' : '')
  return (
    <button
      type="button"
      className="ly-reply-position"
      aria-label={caption + '，' + (link ? label : '在编程台打开')}
      title={label}
      aria-busy={busy}
      disabled={busy}
      onClick={(event) => {
        if (!event.nativeEvent.isTrusted) return
        const selection = window.getSelection()
        if (selection && !selection.isCollapsed && selection.containsNode(event.currentTarget, true)) return
        void open()
      }}
    >
      {children}
      {link && <ArrowUpRight size={12} aria-hidden="true" />}
    </button>
  )
}

function plain(node: Element) {
  const child = node.children[0]
  if (node.children.length !== 1 || !child) return
  if (child.type === 'text') return child.value
  if (
    node.tagName === 'a' &&
    child.type === 'element' &&
    child.tagName === 'code' &&
    child.children.length === 1 &&
    child.children[0].type === 'text'
  )
    return child.children[0].value
}
function honest(text: string, to: Position) {
  if (text.length > 680) return false
  const named = position(text)
  if (named)
    return (
      named.path === to.path && named.line === to.line && named.column === to.column && named.end === to.end
    )
  if (text === to.path || text === './' + to.path || text === to.path.split('/').at(-1)) return true
  const lines = text.match(/(?:第\s*|\b(?:line\s*|L))(\d+)(?:\s*[-–—至]\s*L?(\d+))?\s*(?:行|\b)/i)
  if (lines && (Number(lines[1]) !== to.line || Number(lines[2] ?? lines[1]) !== to.end)) return false
  return !!text.trim() && text.length <= 100 && !/[:#\\/<>%\p{Cc}\p{Cf}]|\.[\w]{1,12}(?:\s|$)/u.test(text)
}

/** Rehype nodes retain their identity in ReactMarkdown. Never reparse
 * HTML or turn a relative destination into an anchor the browser can open. */
export function inlinePositions(
  thread: string,
  entry: string,
  project: string,
  text: string,
  steps: AuditEntry[],
) {
  const source: Answer = {
    owner: scope(),
    thread,
    entry,
    project,
    text,
    steps,
    stale: createStore(() => new Map<string, string>()),
  }
  const marks = new WeakMap<Element, Match>()
  const annotate = () => (tree: Root) => {
    let resolve: ReturnType<typeof verifiedPositions> | undefined
    const todo = [...tree.children].reverse()
    while (todo.length) {
      const node = todo.pop()!
      if (
        node.type !== 'element' ||
        ['pre', 'button', 'script', 'style', 'math', 'svg'].includes(node.tagName)
      )
        continue
      const link = node.tagName === 'a'
      if (!link && node.tagName !== 'code') {
        for (let i = node.children.length - 1; i >= 0; i--) todo.push(node.children[i])
        continue
      }
      const label = plain(node)
      const raw = link ? node.properties.href : label
      if (!label || typeof raw !== 'string') continue
      const to = position(raw, link)
      if (!to || (link && !honest(label, to))) continue
      resolve ??= verifiedPositions(project, steps)
      const proof = resolve(to)
      if (proof) marks.set(node, { to, proof, link, caption: label })
    }
  }
  const render = (node: Element | undefined, children: ReactNode) => {
    const match = node && marks.get(node)
    if (match)
      return (
        <Point key={match.proof.step.id + ':' + match.proof.spot.version} source={source} match={match}>
          {children}
        </Point>
      )
  }
  return { annotate, render }
}
