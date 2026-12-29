import { useMemo, useState } from 'react'
import { Calculator, ChevronRight } from 'lucide-react'
import { inspectLine, readable, outputText, type Line } from './math'
import Desk from './Desk'
import './math.css'

export default function Verification({ items }: { items: Line[] }) {
  const [show, open] = useState(false)
  const rows = useMemo(
    () => items.map((line) => ({ line, ...inspectLine(line) })).filter((v) => !!v.result),
    [items],
  )
  const sample = rows.find((s) => s.agreement === 'different') || rows[0]
  if (!sample?.result) return null
  const discrepancy = sample.agreement === 'different'
  const unit = sample.line.unit || ''
  return (
    <>
      <button
        className="ly-math-jump"
        aria-label="打开本机核算"
        data-disagree={discrepancy}
        onClick={() => open(true)}
      >
        <span>
          <Calculator size={16} />
          {sample.line.inferred ? '按文字试算' : '本机核算'}
        </span>
        <b>
          {readable(sample.line.expression)} {outputText(sample.result, unit)}
        </b>
        <small>
          {discrepancy
            ? '对照值 ' + sample.line.claim + '，请复核'
            : sample.line.inferred
              ? '请核对口径'
              : rows.length > 1
                ? '查看 ' + rows.length + ' 项'
                : '查看算式'}
        </small>
        <ChevronRight size={14} />
      </button>
      {show && <Desk initial={items} close={() => open(false)} />}
    </>
  )
}
