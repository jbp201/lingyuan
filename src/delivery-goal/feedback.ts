import type { Artifact } from '../core/types'
import type { AuditEntry, ToolContext } from '../engine/contracts'
import { namesOf, officeProgress, type OfficeKind } from './office'

type Snapshot = {
  owner: string
  run: string
  steps: readonly AuditEntry[]
  artifacts: readonly Artifact[]
  pause: () => void
}
export type OfficeLedger = () => Snapshot | undefined
type Revision = (
  id: string,
  owner: string,
) => Promise<{ kind: string; revision?: number; createdAt: number } | undefined>
const localVersion: Revision = async (id, owner) =>
  (await import('../studio/library')).studioRevision(id, owner)

/** A short model-facing progress line. The current call has a real tool
 * result, but its terminal audit event is published only after execute
 * returns. Do not forge a success event or trust a title as an identity. */
export function officeFeedback(selected: readonly OfficeKind[], ledger: OfficeLedger, read = localVersion) {
  const confirmed = new Map<OfficeKind, { id: string; createdAt: number }>()
  return async (kind: OfficeKind, ctx: ToolContext, reference?: string) => {
    const data = ledger()
    if (!data || ctx.signal.aborted || data.run !== ctx.runId) return
    const { owner, pause } = data
    const current = () => {
      const live = ledger()
      return !ctx.signal.aborted && live?.run === ctx.runId && live.owner === owner
    }
    function uncertain() {
      if (!current()) return
      pause()
      return '有作品的当前版本无法核对，请提示用户查看本机作品，不要重做。'
    }
    const call = data.steps.find((s) => s.id === ctx.callId)
    const id = reference?.startsWith('studio:') ? reference.slice(7) : ''
    const records = data.artifacts.filter((item) => item.id === id)
    const progress = officeProgress(selected, data)
    if (
      call?.name !== 'create_work' ||
      call.risk !== 'write' ||
      call.decision !== 'allowed' ||
      call.status !== 'running' ||
      call.args?.kind !== kind ||
      call.interrupted ||
      call.fromText ||
      !/^[A-Za-z0-9_-]{1,160}$/u.test(id) ||
      records.length !== 1 ||
      records[0].kind !== kind ||
      records[0].fromReplyTable !== undefined ||
      progress.conflict ||
      progress.results.has(kind)
    )
      return uncertain()
    if (data.steps.some((s) => s !== call && (s.status !== 'success' || s.name === 'ask_user'))) return
    const items = [...progress.results.values(), records[0]]
    try {
      const versions = await Promise.all(items.map((a) => read(a.id, owner)))
      if (!current()) return
      for (const [i, item] of items.entries()) {
        const stamp = versions[i]
        const previous = confirmed.get(item.kind as OfficeKind)
        if (
          !stamp ||
          stamp.kind !== item.kind ||
          stamp.revision !== 1 ||
          (item.kind !== kind && (previous?.id !== item.id || previous.createdAt !== stamp.createdAt))
        )
          return uncertain()
      }
      confirmed.set(kind, { id, createdAt: versions.at(-1)!.createdAt })
      const missing = progress.missing.filter((k) => k !== kind)
      return missing.length
        ? '清单尚缺 ' + namesOf(missing) + '，请勿重做已生成的格式。'
        : '本轮文件已齐，请勿重复创建。'
    } catch {
      // A metadata check never rolls back an existing successful write.
      return uncertain()
    }
  }
}
