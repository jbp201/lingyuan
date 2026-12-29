import { useState } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import { Button, Dialog } from '../../shared'
import type { Output } from './compose'
import { duration, evenly, scriptRows, validTiming, type Timing } from './timing'

interface Props {
  output: Output
  plan: Timing
  change: (value: Timing) => void
  close: () => void
  save: () => void
  progress: string
  error: string
  repair?: { label: string; run: () => void }
  waiting: boolean
  stop: () => void
}
export function ScriptPreview({
  output,
  plan,
  change,
  close,
  save,
  progress,
  error,
  repair,
  waiting,
  stop,
}: Props) {
  const [limit, more] = useState(14)
  const valid = validTiming(output, plan)
  const rows = scriptRows(output, plan)
  const total = plan.seconds.reduce((sum, v) => sum + v, 0)
  const difference = (output.deck.goalSeconds ?? 0) - total
  const back = () => {
    if (waiting) return
    if (progress) stop()
    else close()
  }
  return (
    <Dialog
      wide
      title="逐页讲稿 · Word 预览"
      onClose={back}
      footer={
        <>
          {error && (
            <p className="lydf-error lyx-error" role="alert">
              {error}
              {repair && (
                <Button tone="soft" onClick={repair.run}>
                  {repair.label}
                </Button>
              )}
            </p>
          )}
          {progress ? (
            <span className="lydf-busy" role="status">
              <LoaderCircle size={16} className="lyx-spin" />
              {progress}
            </span>
          ) : null}
          {!waiting && <Button onClick={back}>{progress ? '停止' : '返回核对'}</Button>}
          {!progress && (
            <Button icon={Download} tone="primary" disabled={!valid} onClick={save}>
              保存 Word
            </Button>
          )}
        </>
      }
    >
      <div className="lydf-stack" inert={!!progress}>
        <p className="lydf-tip">
          仅另存页码、标题、出处和计划时间。默认不带讲稿正文。修改配时只用于这份
          Word，不改变演示和演练记录。
        </p>
        {!!output.notes && (
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={plan.notes}
              onChange={(e) => change({ ...plan, notes: e.target.checked })}
            />
            附上 {output.notes} 页演讲备注与选入的原文
          </label>
        )}
        {output.deck.slides.length > output.main && (
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={plan.appendix}
              onChange={(e) => change({ ...plan, appendix: e.target.checked })}
            />
            列出备查页标题与出处，不分配时间
          </label>
        )}
        {plan.notes && <p className="lydf-warn">含个人讲稿和所选备注原文。请确认收件人及信息范围。</p>}
        <div className="lydf-script-bar">
          <div>
            <strong>
              计划 {duration(total)} · 目标 {duration(output.deck.goalSeconds ?? 0)}
            </strong>
            {valid && difference !== 0 && (
              <small>
                {difference > 0 ? '剩余' : '超出'} {duration(Math.abs(difference))}
              </small>
            )}
          </div>
          <Button tone="soft" onClick={() => change({ ...plan, seconds: evenly(output) })}>
            重新均分
          </Button>
        </div>
        {!valid && (
          <p className="lyx-error" role="alert">
            每页配时请输入 0 到 10800 的整数秒。0 表示不计时。
          </p>
        )}
        <div className="lydf-script">
          {rows.slice(0, limit).map((row) => (
            <article key={row.number}>
              <div className="lydf-script-row">
                <div>
                  <small>
                    第 {row.number} 页 ·{' '}
                    {row.backup ? '备查' : duration(row.from) + ' – ' + duration(row.until)}
                  </small>
                  <strong>{row.title}</strong>
                </div>
                {!row.backup && (
                  <label className="lyx-inline">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={10800}
                      value={Number.isFinite(row.seconds) ? row.seconds : ''}
                      aria-label={`第 ${row.number} 页秒数`}
                      onChange={(e) => {
                        const seconds = plan.seconds.slice()
                        seconds[row.number - 1] = e.currentTarget.valueAsNumber
                        change({ ...plan, seconds })
                      }}
                    />
                    秒
                  </label>
                )}
              </div>
              <p className="lydf-locator">{row.source}</p>
              {row.notes && <blockquote>{row.notes}</blockquote>}
            </article>
          ))}
        </div>
        {rows.length > limit && <Button onClick={() => more(limit + 14)}>显示更多讲稿</Button>}
      </div>
    </Dialog>
  )
}
