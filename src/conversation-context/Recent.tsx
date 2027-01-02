import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Report } from './inspect'
import { number, type RecentTurn } from './policy'

/** Preview the same filtered question and reply used by inputForTurn.
 * Long text is mounted only while the user asks to inspect it. */
export function Recent({
  max,
  turns,
  choose,
  after,
  fresh,
}: {
  max: number
  turns: RecentTurn[]
  choose: (count: number) => void
  after?: Report
  fresh: boolean
}) {
  const group = useId()
  const [open, show] = useState(false)
  const kept = (t: RecentTurn) =>
    after?.rows?.[t.user]?.state === 'kept' && after?.rows?.[t.answer]?.state === 'kept'
  const included = after?.rows && !fresh ? turns.filter(kept).length : undefined
  const chars = turns.reduce((n, t) => n + t.question.length + t.response.length, 0)
  return (
    <>
      <section className="ly-cctx-range ly-cctx-retain">
        <b>保留最近的问答原文</b>
        <div role="radiogroup" aria-label="保留最近的问答原文">
          {Array.from({ length: max + 1 }, (_, n) => (
            <label key={n}>
              <input
                type="radio"
                name={group}
                aria-label={n ? '保留最近 ' + n + ' 轮原文' : '仅摘录'}
                checked={n === turns.length}
                onChange={() => {
                  if (!n) show(false)
                  choose(n)
                }}
              />
              <span>{n ? n + ' 轮' : '仅摘录'}</span>
            </label>
          ))}
        </div>
      </section>
      {turns.length > 0 && (
        <details className="ly-cctx-picker" onToggle={(e) => show(e.currentTarget.open)}>
          <summary>
            <span>
              核对原文 · {number(chars)} 字符
              {included !== undefined && ' · 预计带入 ' + included + '/' + turns.length + ' 轮'}
            </span>
            <ChevronDown size={15} />
          </summary>
          <div>
            <small>以下问答单独带入，不再自动摘句。已按本机规则清理敏感片段、网址、代码块和图片。</small>
            {open &&
              turns.map((t) => (
                <div className="ly-cctx-expanded ly-cctx-pair" key={t.user}>
                  {included !== undefined && included < turns.length && (
                    <small className={kept(t) ? '' : 'ly-cctx-warning'}>
                      {kept(t) ? '预计带入' : '容量略去'}
                    </small>
                  )}
                  <p>
                    <b>提问 #{t.user + 1}</b>
                    {t.question}
                  </p>
                  <p>
                    <b>回答 #{t.answer + 1}</b>
                    {t.response}
                  </p>
                </div>
              ))}
          </div>
        </details>
      )}
      {included !== undefined && included < turns.length && (
        <p className="ly-cctx-warning" role="status">
          首个请求预计放不下 {turns.length - included} 轮原文。可减少保留轮数，把要点写入摘录。
        </p>
      )}
    </>
  )
}
