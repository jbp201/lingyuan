import { interruptible, linkSignals } from '../../engine/common'
import type { CodeWorkspace } from '../workspace'
import { sizes, type Location } from './contract'
import { measure, type Measurement } from './render'
import { loadSaved, type Saved } from './saved'
import type { Issue, Report, Receipt, Related } from './result'
import { includeStyles } from './styles'

export type Target = { workspace: CodeWorkspace; lease: string; active: () => boolean; signal: AbortSignal }
const moved = '对话或授权项目已变化，请重新检查。'
export function verify({ workspace, lease, active, signal }: Target) {
  signal.throwIfAborted()
  const state = workspace.getState()
  if (!active() || state.opening || state.writing || workspace.project?.lease !== lease) throw Error(moved)
  return workspace.assertCurrent(lease).id
}

function merge(saved: Saved, scans: Measurement[]): Report {
  const { projection } = saved
  const entries = new Map<string, Issue>()
  let limited = projection.partial
  const views = scans.map(({ report, partial }) => {
    const { width, layout, scrollWidth, visited, total, items } = report
    limited ||= partial || report.limited
    function add(code: Issue['code'], point: Location, box: number, textOverflow = false) {
      const { tag, line, column } = point
      const key = [code, line, column].join(':')
      let entry = entries.get(key)
      if (!entry) {
        entry = { code, tag, line, column, at: [] }
        entries.set(key, entry)
      }
      entry.at.push(width)
      if (code === 'overflow') {
        ;(entry.box ??= []).push(box)
        if (textOverflow) entry.textOverflow = true
      }
    }
    for (const hit of items) {
      const point = /^\d{1,4}$/.test(hit.id) ? projection.positions[Number(hit.id)] : undefined
      if (!point || (point.tag !== hit.tag && point.tag !== 'element')) {
        limited = true
        continue
      }
      add(hit.code, point, hit.width, hit.textOverflow)
    }
    const unlocated = scrollWidth > layout + 1 && !items.some((hit) => hit.code === 'overflow')
    if (unlocated) add('overflow', { tag: 'page', line: 0, column: 0, length: 0 }, scrollWidth)
    return { width, layout, scrollWidth, visited, total: total + Number(unlocated) }
  })
  const issues = [...entries.values()].sort(
    (a, b) =>
      Number(b.code === 'overflow') - Number(a.code === 'overflow') ||
      a.line - b.line ||
      a.column - b.column,
  )
  return {
    path: saved.path,
    views,
    issues,
    found: issues.length,
    css: saved.links,
    skippedCSS: saved.missing,
    scripts: projection.scripts,
    media: projection.media,
    limited,
    empty: !projection.content,
  }
}
const timeout = () => new DOMException('静态布局检查超时，请缩小页面。', 'TimeoutError')
async function inspect<T>(
  target: Target,
  path: string,
  expected: string | undefined,
  run: (saved: Saved, signal: AbortSignal, check: () => void) => Promise<T>,
) {
  verify(target)
  const control = new AbortController()
  const { signal } = control
  const detach = linkSignals(control, target.signal)
  const stop = () => control.abort(Error(moved))
  const timer = setTimeout(() => control.abort(timeout()), 12000)
  const end = performance.now() + 12000
  const check = () => {
    signal.throwIfAborted()
    if (performance.now() >= end) throw timeout()
    verify(target)
  }
  const watch = target.workspace.subscribe(() => {
    if (
      !target.active() ||
      target.workspace.project?.lease !== target.lease ||
      target.workspace.getState().opening
    )
      stop()
  })
  window.addEventListener('lingyuan:scope-leave', stop)
  try {
    const saved = await interruptible(loadSaved(path, { ...target, signal, check }, expected), signal)
    check()
    const result = await interruptible(run(saved, signal, check), signal)
    check()
    return result
  } catch (error) {
    if (target.signal.aborted) throw target.signal.reason
    // Never relay raw frame exceptions, CSS diagnostics or platform paths.
    const note = error instanceof Error ? error.message : ''
    if (
      note.length < 100 &&
      /^(?:静态布局检查超时|页面或样式已变化|页面样式超过|此页面直接引用|对话或授权项目|本机静态布局检查|无法读取保存版|HTML (?:结构|超过))/.test(
        note,
      )
    )
      throw Error(note)
    throw Error('本机未能核对静态布局，请检查项目与页面规模。')
  } finally {
    clearTimeout(timer)
    watch()
    detach()
    window.removeEventListener('lingyuan:scope-leave', stop)
    control.abort()
  }
}

export function checkPage(target: Target, path: string): Promise<Receipt> {
  return inspect(target, path, undefined, async (saved, signal, check) => {
    const scans: Measurement[] = []
    for (const size of sizes) {
      check()
      scans.push(await measure(saved.layout, size, signal))
    }
    check()
    const report = merge(saved, scans)
    try {
      await includeStyles(saved, scans, report, signal)
    } catch {
      check()
      // An unavailable optional source hint must not discard measurements.
    }
    check()
    await saved.verify()
    return { report, version: saved.version, signature: saved.signature }
  })
}
export function verifyReceipt(target: Target, prior: Receipt, hint?: Related) {
  return inspect(target, prior.report.path, prior.version, async (saved) => {
    if (saved.signature !== prior.signature) throw Error('页面或样式已变化，请重新检查保存版。')
    if (!hint) return saved.version
    // Resolve only against the original page and its own loaded dependency
    // set. Never turn a receipt field into a new path request.
    const file = saved.file(hint.path)
    const at = hint.column - 1
    if (
      !file ||
      file.text
        .split('\n')
        [hint.line - 1]?.slice(at, at + hint.property.length)
        .toLowerCase() !== hint.property
    )
      throw Error('页面或样式已变化，请重新检查保存版。')
    return file.version
  })
}
