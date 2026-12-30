import { CheckCircle2, MapPin, TriangleAlert } from 'lucide-react'
import { formatBytes } from '../../shared/lan'
import type { OfficeIssue, OfficeReport } from '../check/contract'
import './reports.css'

const names = { checked: '核对范围内未发现异常', blocked: '导出还有问题', attention: '有细节需要确认' }
export function Result({
  report,
  previous,
  target,
  checked,
  embedded = false,
}: {
  report: OfficeReport
  previous: boolean
  target: (issue?: OfficeIssue) => void
  checked?: number
  embedded?: boolean
}) {
  const Mark = report.status === 'checked' ? CheckCircle2 : TriangleAlert
  const count = report.errors + report.warnings
  return (
    <div className="ly-export-report" data-previous={previous}>
      <div className="ly-check-head" data-status={report.status}>
        <Mark size={20} aria-hidden />
        <div>
          <strong>{previous ? '仅供回看的上次结果' : names[report.status]}</strong>
          <small>
            {[
              checked ? new Date(checked).toLocaleString('zh-CN', { hour12: false }) : '',
              report.bytes ? formatBytes(report.bytes) : '',
              report.errors ? report.errors + ' 项错误' : '',
              report.warnings ? report.warnings + ' 项提醒' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
      </div>
      {!!report.metrics.length && (
        <dl aria-label="文件检查数据">
          {report.metrics.map((m, i) => (
            <div key={i}>
              <dt>{m.label}</dt>
              <dd>
                {m.value.toLocaleString('zh-CN')}
                {m.unit || ''}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!!report.issues.length && (
        <ol className="ly-check-issues" aria-label="需要核对的位置">
          {report.issues.map((issue, i) => (
            <li key={i}>
              <div>
                <b data-level={issue.severity}>
                  {issue.severity === 'error' ? '错误' : '提醒'}
                  {issue.address ? ' · ' + issue.address : ''}
                </b>
                <p>{issue.message}</p>
              </div>
              {issue.locator && !previous && (
                <button
                  className="text-btn"
                  type="button"
                  title={'定位到' + (issue.address || '作品')}
                  onClick={() => target(issue)}
                >
                  <MapPin size={15} />
                  定位
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {count > report.issues.length && <small>当前列出前 {report.issues.length} 项。</small>}
      <p className="footnote">{report.note}</p>
      {!embedded && !previous && (
        <button type="button" className="text-btn" onClick={() => target()}>
          打开这份作品
        </button>
      )}
    </div>
  )
}
