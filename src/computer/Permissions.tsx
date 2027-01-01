import { CircleCheck, CircleHelp, Minus, Send } from 'lucide-react'
import { actions, type ActionRecord, type WindowLevel } from './contracts'
import { explains, levels, narrower } from './limits'
import './permissions.css'

const order: WindowLevel[] = ['full', 'form', 'view']

export function ScopePicker({
  level,
  busy,
  pick,
}: {
  level: WindowLevel
  busy: boolean
  pick: (value: WindowLevel) => void
}) {
  return (
    <fieldset className="ly-win-permit" disabled={busy}>
      <legend>本次允许</legend>
      <div>
        {order.map((key) => (
          <label key={key} data-picked={level === key}>
            <input
              type="radio"
              name="ly-win-level"
              data-ly-window-level=""
              value={key}
              checked={level === key}
              onChange={() => pick(key)}
            />
            {levels[key]}
          </label>
        ))}
      </div>
      <p>{explains[level]}</p>
    </fieldset>
  )
}

export function Restrict({
  level,
  busy,
  change,
}: {
  level: WindowLevel
  busy: boolean
  change: (value: WindowLevel) => void
}) {
  return (
    <section className="ly-win-level">
      <strong>{levels[level]}</strong>
      <p>{explains[level]}</p>
      {level !== 'view' && (
        <div>
          {order
            .filter((l) => narrower(level, l))
            .map((l) => (
              <button
                key={l}
                type="button"
                className="btn sm"
                disabled={busy}
                data-ly-window-action="restrict"
                data-ly-window-level={l}
                onClick={() => change(l)}
              >
                收窄为{levels[l]}
              </button>
            ))}
        </div>
      )}
      <small>收窄后旧编号失效。扩大范围须撤销并重新授权。</small>
    </section>
  )
}
export function Results({ rows }: { rows?: ActionRecord[] }) {
  if (!rows?.length) return null
  return (
    <section className="ly-win-checks" aria-label="动作核对">
      <strong>动作核对</strong>
      <small>仅列本次授权的最近 5 步，控件变化不代表已经保存或提交。</small>
      <Records rows={rows.slice(0, 1)} />
      {rows.length > 1 && (
        <details>
          <summary>查看较早的 {rows.length - 1} 步</summary>
          <Records rows={rows.slice(1)} />
        </details>
      )}
    </section>
  )
}
function Records({ rows }: { rows: ActionRecord[] }) {
  return (
    <ol>
      {rows.map((r) => {
        const Icon =
          r.verdict === 'changed'
            ? CircleCheck
            : r.verdict === 'unchanged'
              ? Minus
              : r.verdict === 'sent'
                ? Send
                : CircleHelp
        return (
          <li key={r.step} data-check={r.verdict}>
            <Icon size={16} />
            <span>
              <b>
                第 {r.step} 步 ·{' '}
                {r.subject ?? (r.operation === 'point' ? '按位置点击' : actions[r.operation])}
              </b>
              <span>{r.detail}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
