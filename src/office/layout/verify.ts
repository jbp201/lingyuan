import type { Work } from '../../studio/model'
import { uid } from '../../studio/model'
import type { Revision } from '../revise'
import type { ExportLink } from '../verification/lane'
import type { OfficeReport } from '../check/contract'
import { fingerprint, queueExport } from '../check/shared'

/** The authorized revision alone is exported, entirely in memory. This is
 * intentionally NOT a check_office ticket and cannot be used for reading
 * an attachment or any other version by a model-supplied key. */
export async function preflight(owner: string, change: Revision, signal: AbortSignal, guard: () => void) {
  const now = Date.now()
  const stamp = { id: uid(), createdAt: now, updatedAt: now }
  const content = change.content
  const title = change.title.trim()
  const version = { ...stamp, kind: content.kind, revision: 1 }
  const planned: Work = { ...version, content, title, preview: '' }
  let checked: ExportLink | undefined
  try {
    guard()
    const digest = await fingerprint(owner, planned)
    guard()
    if (digest) {
      const receipt = { ...version, digest }
      checked = { key: 'R1', version: receipt }
      if (!(change.review.kind === 'sheet' && change.review.impact?.incomplete)) {
        const { inspectExport } = await import('../check/scan')
        guard()
        const { report } = await queueExport(() => {
          guard()
          return inspectExport(planned, receipt, signal, guard)
        })
        guard()
        checked = { ...checked, report, checkedAt: Date.now(), via: 'local' }
      }
    }
  } catch {
    // A missing local reader must not discard an approved revision. A
    // cancelled request or a changed workspace, however, must not commit.
    guard()
  }
  return {
    options: { ...stamp, duplicateOnConflict: true },
    link(saved: Work) {
      if (
        saved.id === stamp.id &&
        saved.title === title &&
        saved.createdAt === stamp.createdAt &&
        saved.updatedAt === stamp.updatedAt &&
        saved.content === content &&
        saved.kind === version.kind &&
        saved.revision === 1
      )
        return checked
    },
  }
}

const formats = { slides: 'PPTX', document: 'DOCX', sheet: 'XLSX' }
const manual = {
  slides: '请人工核对字体、换行与放映效果。',
  document: '请人工核对分页、引文与事实。',
  sheet: '请人工核对公式口径和数据来源。',
}

/** Never include excerpts, raw XML or exceptions. A scoped edit can
 * include unseen slides / notes in the saved file. Its report stays local. */
export function receipt(change: Revision, report: OfficeReport | undefined, restricted: boolean) {
  const kind = change.content.kind
  const format = formats[kind]
  const reflow = change.expanded ? '自动续排 ' + change.expanded + ' 页，需复核页码引用。' : ''
  const result = !report
    ? '未完成本机 ' + format + ' 检查，请在作品中检查导出。'
    : report.status === 'blocked'
      ? '本机 ' + format + ' 导出检查遇到问题，不能确认文件可用。'
      : '已在本机导出并回读 ' +
        format +
        '，' +
        (report.status === 'checked' ? '核查范围内未发现异常。' : '有需复查的提醒。')
  const issues =
    restricted || !report
      ? []
      : report.issues.slice(0, 2).map((issue) => (issue.address ? issue.address + ' ' : '') + issue.message)
  return [reflow, result, ...issues, report ? '结果见本机作品卡。' : '', manual[kind]].join('')
}
