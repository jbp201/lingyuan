import type { AuditEntry } from '../../engine/contracts'
import { consistent } from '../../engine/check-outcome'
import { npmReview } from './protocol'

/** Keep the original failed steps visible. Only replace the collapsed title
 * when a later run of the same check has an unambiguous result. */
export function repeatedCheck(steps: readonly AuditEntry[]) {
  const failed = steps.filter((s) => s.status !== 'success')
  if (!failed.length || failed.some((s) => s.status !== 'error' || !npmReview(s))) return
  const last = steps.findLast((s) => s.risk !== 'read' && s.name !== 'update_progress')
  if (!last || last.status !== 'success' || !npmReview(last)) return
  const version = (step: AuditEntry) =>
    /^check:([a-f\d]{64}):[a-zA-Z\d_-]+$/.exec(step.reference ?? '')?.[1]
  const key = version(last)
  if (!key) return
  try {
    const latest = JSON.parse(last.result || '')
    if (
      latest.status !== 'finished' ||
      latest.exitCode !== 0 ||
      'output' in latest ||
      !['test', 'types', 'build', 'lint'].includes(latest.kind) ||
      typeof latest.name !== 'string' ||
      !/^[a-z][\w:.-]{0,62}$/i.test(latest.name)
    )
      return
    const same = (s: AuditEntry) =>
      version(s) === key &&
      s.decision === 'allowed' &&
      s.risk === 'command' &&
      s.args?.action === 'npm_run' &&
      s.args.script === latest.name &&
      s.summary === 'npm run ' + latest.name
    if (!same(last)) return
    for (const attempt of failed) {
      if (!same(attempt)) return
      const report = JSON.parse(attempt.result || '')
      if (
        report.name !== latest.name ||
        report.kind !== latest.kind ||
        report.status !== 'failed' ||
        !Number.isSafeInteger(report.exitCode) ||
        report.exitCode === 0 ||
        'output' in report
      )
        return
    }
    const counts = latest.reported
    if (counts && (!consistent(counts) || counts.fail > 0)) return
    const summary =
      latest.kind === 'test' && counts && counts.tests > 0 && counts.tests === counts.pass
        ? '复测 ' + counts.tests + ' 项通过'
        : '再次运行退出码 0'
    return summary + ' · 此前 ' + failed.length + ' 次未通过'
  } catch {
    return
  }
}
