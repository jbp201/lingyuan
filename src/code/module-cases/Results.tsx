import { AlertCircle, Check, Clock3, RotateCcw } from 'lucide-react'
import { maskText } from '../../shared/credential-preview'
import { labels, displayJSON, summary, type CaseReport, type Verdict } from './cases'
import './cases.css'

const reasons: Partial<Record<Verdict, string>> = {
  changed: '文件、草稿或授权已变化。请重新准备快照。',
  load: '模块初始化失败。请检查入口或本地依赖的顶层代码。',
  missing: '没有找到可直接调用的命名导出。请检查名称、大小写和导出方式。',
  threw: '调用时出现异常或 Promise 被拒绝。未收集异常原文。',
  empty: '函数没有返回值。undefined 与 null 不相同。',
  invalid: '结果不是可比较的 JSON。请检查数字精度和范围、特殊对象、属性访问器或循环引用。',
  large: '结果超出本机比较范围，未用缩短值作比较。',
  unavailable: '此环境无法启动隔离用例，请检查应用版本。',
  timeout: '已到运行时限，此例已停止。',
  skipped: '本次没有执行到这里。',
}

export default function Results({ report, again }: { report: CaseReport; again?: () => void }) {
  const pending = report.outcomes.some((o) => o.status === 'pending')
  return (
    <div className="ly-mc-results">
      <div className="ly-mc-caption">
        <strong aria-live="polite">
          {pending
            ? '正在核对 · ' +
              report.outcomes.filter((o) => o.status !== 'pending').length +
              ' / ' +
              report.outcomes.length
            : summary(report.outcomes)}
        </strong>
        <bdi>
          {report.spec.exportName} · {report.files} 个文件{report.drafts ? ' · 含草稿' : ''}
        </bdi>
        {again && !pending && (
          <button type="button" className="text-btn" onClick={again}>
            <RotateCcw size={14} />
            {report.thread ? '本机复测' : '核对后复测'}
          </button>
        )}
      </div>
      {report.outcomes.map((item, i) => {
        const example = report.spec.cases[i]
        const wait = item.status === 'pending' || item.status === 'skipped' || item.status === 'stopped'
        const Icon = wait ? Clock3 : item.status === 'match' ? Check : AlertCircle
        return (
          <details key={i} data-state={wait ? 'wait' : item.status === 'match' ? 'match' : 'failed'}>
            <summary>
              <span>第 {i + 1} 例</span>
              <b>
                <Icon size={14} />
                {labels[item.status]}
              </b>
            </summary>
            <dl>
              <dt>参数</dt>
              <dd dir="ltr">{displayJSON(maskText(JSON.stringify(example.args)))}</dd>
              <dt>预期</dt>
              <dd dir="ltr">{displayJSON(maskText(JSON.stringify(example.expect)))}</dd>
              {item.actual !== undefined && (
                <>
                  <dt>实收</dt>
                  <dd dir="ltr">{displayJSON(maskText(item.actual))}</dd>
                </>
              )}
            </dl>
            {reasons[item.status] && <p>{reasons[item.status]}</p>}
          </details>
        )
      })}
      <small>展开各例可查看本次快照的结果，疑似凭据已遮挡。只验证上述用例。</small>
    </div>
  )
}
