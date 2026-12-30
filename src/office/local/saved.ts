import { scope, useStoreStatus } from '../../core/app'
import { loadWork, openEditor, studioRevision } from '../../studio/library'
import { defaultNames, type Work } from '../../studio/model'
import type { Draft } from '../../studio/session'
import type { OfficeIssue, OfficeReport, OfficeVersion } from '../check/contract'
import { checkedPlace, fingerprint, queueExport } from '../check/shared'

export class LocalCheckError extends Error {}
const stale = () =>
  new LocalCheckError('这份作品已改动或无法确认保存版本。请返回编辑器核对保存状态，再检查当前版本。')

// This path requires the live, registered editor. No work ID, path, report
// from storage or arbitrary version supplied by a caller can authorize a read.
function session(draft: Draft, expected: Work, signal: AbortSignal) {
  const owner = draft.scope
  const guard = () => {
    if (signal.aborted) throw new DOMException('检查已取消。', 'AbortError')
    const view = draft.read()
    if (
      !owner ||
      !useStoreStatus.getState().ready ||
      scope() !== owner ||
      openEditor(expected.id, owner) !== draft ||
      view.status !== 'ready' ||
      view.work !== expected
    )
      throw stale()
  }
  const { id, kind, revision, createdAt, updatedAt } = expected
  if (
    (kind !== 'document' && kind !== 'sheet' && kind !== 'slides') ||
    expected.content.kind !== kind ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  )
    throw stale()
  const version = { id, kind, revision, createdAt, updatedAt } as const
  const metadata = async () => {
    guard()
    const item = await studioRevision(id, owner)
    guard()
    // Older summary rows have no revision. The saved work below must always
    // match by revision and digest, including when the summary lacks it.
    if (
      !item ||
      item.kind !== kind ||
      item.createdAt !== createdAt ||
      item.updatedAt !== updatedAt ||
      (item.revision !== undefined && item.revision !== revision)
    )
      throw stale()
  }
  const saved = async (previous?: OfficeVersion) => {
    await metadata()
    guard()
    const work = await loadWork(id, owner)
    guard()
    if (
      work.id !== id ||
      work.kind !== kind ||
      work.content.kind !== kind ||
      work.revision !== revision ||
      work.createdAt !== createdAt ||
      work.updatedAt !== updatedAt
    )
      throw stale()
    const digest = await fingerprint(owner, work)
    guard()
    if (!digest) throw new LocalCheckError('未能核对当前版本。作品可能过大，或设备不支持本机摘要校验。')
    if (previous) {
      if (digest !== previous.digest) throw stale()
    } else {
      // Opening a deep link can override the selected tab or slide. Only
      // that view choice and Draft.write's title normalization are allowed.
      const stored = work.content
      const source = expected.content
      const content =
        (source.kind === 'sheet' || source.kind === 'slides') &&
        (stored.kind === 'sheet' || stored.kind === 'slides')
          ? { ...source, active: stored.active }
          : source
      const visible = await fingerprint(owner, {
        ...expected,
        title: expected.title.trim() || defaultNames[kind],
        content,
      })
      guard()
      if (visible !== digest) throw stale()
    }
    await metadata()
    guard()
    return { work, version: { ...version, digest } }
  }
  return { guard, saved }
}

export function inspectSaved(draft: Draft, expected: Work, signal: AbortSignal): Promise<OfficeReport> {
  const { saved, guard } = session(draft, expected, signal)
  guard()
  return queueExport(async () => {
    const { work, version } = await saved()
    guard()
    const { inspectExport } = await import('../check/scan')
    guard()
    const { report } = await inspectExport(work, version, signal, guard)
    await saved(version)
    guard()
    return report
  })
}

export async function locateSaved(
  draft: Draft,
  expected: Work,
  report: OfficeReport,
  issue: OfficeIssue,
  signal: AbortSignal,
) {
  if (!issue.locator || !report.issues.includes(issue)) throw stale()
  const { saved, guard } = session(draft, expected, signal)
  const { work } = await saved(report.version)
  guard()
  try {
    return checkedPlace(work, issue.locator)
  } catch (e) {
    throw new LocalCheckError(e instanceof Error ? e.message : '请在编辑器中核对报告所示位置。')
  }
}
