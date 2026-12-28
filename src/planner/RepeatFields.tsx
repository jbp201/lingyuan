import type { Schedule } from './contracts'
import { allDay, dateLabel, dayOf, weekday } from './dates'
import { maxCount, periods, type Period } from './repetition'

export interface Preview {
  error?: string
  rows: { slot: Schedule; warning?: string; included: boolean }[]
  selected: Schedule[]
}
interface Props {
  period: Period
  count: number
  preview: Preview
  change: (value: Period) => void
  adjust: (n: number) => void
  skip: (day: string) => void
}

export function RepeatFields({ period, count, preview, change, adjust, skip }: Props) {
  const { rows, selected } = preview
  const warnings = rows.filter((row) => row.warning).length
  return (
    <div className="field">
      <span>重复安排</span>
      <div className="lyd-repeat-rule">
        <select aria-label="重复频率" value={period} onChange={(e) => change(e.target.value as Period)}>
          {Object.entries(periods).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {period !== 'once' && (
          <label>
            共
            <input
              aria-label="重复总次数"
              type="number"
              inputMode="numeric"
              min={2}
              max={maxCount}
              value={count || ''}
              onChange={(e) => adjust(Number(e.target.value))}
            />
            次
          </label>
        )}
      </div>
      {period !== 'once' && (
        <>
          <small>
            含首次，最多 {maxCount} 次。每次可单独改期或撤销完成，后续事项和步骤从待办开始。
            {period === 'monthly' && ' 短月取该月最后一天，之后恢复首次日期。'}
            {period === 'weekdays' && ' 不跳过法定节假日。'}
          </small>
          {!!selected.length && (
            <details className="lyd-repeat-list">
              <summary>
                核对 {selected.length} 项 · 至 {dayOf(selected.at(-1)?.start)}
                {warnings ? ' · 重叠 ' + warnings + ' 项' : ''}
              </summary>
              {!allDay(selected[0].start) && (
                <small>按本机时区保留钟点。夏令时跳过的时刻需手动调整，出现两次的时刻取较早一次。</small>
              )}
              <div>
                {rows.map(({ slot, included, warning }, index) => (
                  <label key={slot.start}>
                    <input
                      type="checkbox"
                      checked={included}
                      disabled={!index}
                      onChange={() => skip(slot.start!)}
                    />
                    <span>
                      {dateLabel(slot, true)} · 周{weekday(dayOf(slot.start))}
                      {warning && <small>与{warning}时间重叠</small>}
                    </span>
                  </label>
                ))}
              </div>
            </details>
          )}
          {warnings > 0 && (
            <small className="lyd-notice">
              有 {warnings} 项与其他安排重叠，可展开核对并取消勾选。仍可保存。
            </small>
          )}
        </>
      )}
    </div>
  )
}
