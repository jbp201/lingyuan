import { ChevronDown } from 'lucide-react'
import { effectiveThinking, effortNames, supportedEffort } from '../engine/effort'
import type { Route, Thinking } from '../engine'
import './member-effort.css'

/** Member overrides belong to one route. They are cleared on model changes. */
export default function MemberEffort({
  label,
  route,
  value,
  base,
  change,
}: {
  label: string
  route: Route
  value?: Thinking
  base?: Thinking
  change: (level?: Thinking) => void
}) {
  const current = value === undefined && base !== undefined ? '' : effectiveThinking(route, value)
  return (
    <span
      className="ly-member-effort"
      title={'思考强度 · ' + effortNames[effectiveThinking(route, value ?? base)]}
    >
      <select
        aria-label={label + '的思考强度'}
        value={current}
        onChange={(e) => change((e.target.value || undefined) as Thinking | undefined)}
      >
        {base !== undefined && (
          <option value="">跟随团队 · {effortNames[effectiveThinking(route, base)]}</option>
        )}
        {supportedEffort(route).map((t) => (
          <option key={t} value={t}>
            {effortNames[t]}
          </option>
        ))}
      </select>
      <ChevronDown size={13} aria-hidden />
    </span>
  )
}
