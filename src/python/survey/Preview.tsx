import { useState } from 'react'
import { describeIssue, type Preview as Report } from './inspect'
import type { Survey } from './model'

type Props = { values: Survey; report: Report; fields: string[]; rows: string[][] }

export function Preview({ values: v, report: r, fields, rows }: Props) {
  const [limit, more] = useState(6)
  const [expanded, select] = useState<Report['excluded'][number]>()
  const likert = v.kind === 'likert'
  const a = r.levels[0],
    b = r.levels[1]
  if (r.issues.length)
    return (
      <div role="alert" className="alert-panel">
        {r.issues.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
    )
  const sample = r.sample[0]
  return (
    <>
      <div className="lyq-totals" aria-label="答卷预检" aria-live="polite">
        <span>
          <small>预计纳入</small>
          <b>{r.used}</b>
        </span>
        <span>
          <small>排除整行</small>
          <b>{r.excluded.length}</b>
        </span>
        <span>
          <small>含缺失</small>
          <b>{r.empty}</b>
        </span>
        {likert ? (
          <>
            <span>
              <small>含越界</small>
              <b>{r.outside}</b>
            </span>
            <span>
              <small>格式异常</small>
              <b>{r.invalid}</b>
            </span>
          </>
        ) : (
          <>
            <span>
              <small>行类别</small>
              <b>{a.length}</b>
            </span>
            <span>
              <small>列类别</small>
              <b>{b.length}</b>
            </span>
          </>
        )}
      </div>
      {!r.used ? (
        <p className="lyq-alert">没有有效答卷，运行后仅能核对排除情况。请检查题项和编码。</p>
      ) : likert && r.used < 2 ? (
        <p className="lyq-alert">只有一份完整答卷，可计分，无法估计 α。</p>
      ) : !likert && Math.min(a.length, b.length) < 2 ? (
        <p className="lyq-alert">有效类别不足两类，运行后仅列描述统计。</p>
      ) : !likert && !!r.sparse ? (
        <p className="lyq-alert">
          {r.sparse} 格预期频数低于 5。卡方近似可能不可靠，运行后保留 χ² 和 V，省略近似 p 值。
        </p>
      ) : null}
      {!!r.excluded.length && (
        <details className="lyq-skipped" open={r.excluded.length <= 6}>
          <summary>核对排除的 {r.excluded.length} 行</summary>
          <small>表头为第 1 行。点击行号核对原值。同一行可有多个原因，只排除一次。</small>
          <ol>
            {r.excluded.slice(0, limit).map((issue) => (
              <li key={issue.row}>
                <button
                  type="button"
                  aria-label={'核对第 ' + issue.row + ' 行原值'}
                  aria-expanded={expanded === issue}
                  onClick={() => select(expanded === issue ? undefined : issue)}
                >
                  <b>第 {issue.row} 行</b>
                  <span>{describeIssue(issue)}</span>
                </button>
                {expanded === issue && (
                  <div className="lyq-original">
                    {[...issue.empty, ...issue.outside, ...issue.invalid].map((key) => {
                      const field = likert
                        ? v.items[Number(key.slice(1)) - 1]
                        : key === '行变量'
                          ? v.x
                          : v.y
                      const raw = rows[issue.row - 2]?.[fields.indexOf(field)] ?? ''
                      return (
                        <p key={key}>
                          {key} · {field}
                          <code>
                            {raw.trim() ? raw.slice(0, 100) + (raw.length > 100 ? '…' : '') : '（空白）'}
                          </code>
                        </p>
                      )
                    })}
                  </div>
                )}
              </li>
            ))}
          </ol>
          {r.excluded.length > limit && (
            <button type="button" className="text-btn" onClick={() => more(limit + 30)}>
              继续查看
            </button>
          )}
        </details>
      )}
      {sample && (
        <details className="lyq-scoring">
          <summary>
            试算第 {sample.row} 行 · 总分 {sample.total} · 题均分 {Number(sample.score.toFixed(3))}
          </summary>
          <ol>
            {v.items.map((name, i) => (
              <li key={name}>
                <span>
                  Q{i + 1} · {name}
                  {v.reverse.includes(name) ? '（反向）' : ''}
                </span>
                <b>
                  {sample.raw[i]} → {sample.scored[i]}
                </b>
              </li>
            ))}
          </ol>
          <small>左侧为原值，右侧为计入总分的分值。原始作答保持不变。</small>
        </details>
      )}
      {!likert && !!r.used && (
        <div className="lyq-pattern">
          <span>
            <b>行</b> {a.join('、')}
          </span>
          <span>
            <b>列</b> {b.join('、')}
          </span>
        </div>
      )}
      <small>本机预检按完整答卷计数，实际纳入与排除以 Python 结果为准。</small>
    </>
  )
}
