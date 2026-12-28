import { ArrowUpRight, FileText } from 'lucide-react'
import type { RunInput } from '../contracts'
import type { Project } from '../projects'
import { classroom, type ResearchReport } from './analysis'

export type Snapshot = { project: Project; input: RunInput; report: ResearchReport; at: number }
export const teaching = (snapshot: Snapshot) => snapshot.input.datasets[0].csv === classroom().csv
function number(n: number) {
  return Number(n.toPrecision(5)).toString()
}

export function Interval({ report }: { report: ResearchReport }) {
  const test = report.interval
  if (!test) return null
  const { lower, upper, estimate, confidence } = test
  const lo = Math.min(lower, 0)
  const width = Math.max(upper, 0) - lo
  if (!width || !Number.isFinite(width)) return null
  const x = (n: number) => 42 + ((n - lo) * 376) / width
  return (
    <svg
      className="lyp-ci"
      viewBox="0 0 460 95"
      width="460"
      height="95"
      role="img"
      aria-label={
        report.variable +
        ' ' +
        number(estimate) +
        '，' +
        confidence +
        '% 置信区间 ' +
        number(lower) +
        ' 到 ' +
        number(upper)
      }
      fontSize={14}
    >
      <line x1="26" x2="434" y1="44" y2="44" stroke="#b6bed1" />
      <line x1={x(0)} x2={x(0)} y1="27" y2="70" stroke="#8990a4" strokeDasharray="4 3" />
      <text x={x(0)} y="86" fill="#707b92" textAnchor="middle">
        0
      </text>
      <g stroke="#6457dc">
        <line strokeWidth="4" x1={x(lower)} x2={x(upper)} y1="44" y2="44" />
        {[lower, upper].map((n, i) => (
          <line key={i} strokeWidth="2.4" x1={x(n)} x2={x(n)} y1="35" y2="53" />
        ))}
        <circle cx={x(estimate)} cy="44" r="6" fill="#6457dc" />
      </g>
      <text
        textAnchor="middle"
        x={Math.max(55, Math.min(405, x(estimate)))}
        y="18"
        fontSize="15"
        fontWeight="600"
        fill="#5547c9"
      >
        {number(estimate)}
      </text>
      <text
        x={Math.max(6, x(lower) - 8)}
        y="64"
        textAnchor={x(lower) < 90 ? 'start' : 'end'}
        fill="#5e6982"
      >
        {number(lower)}
      </text>
      <text
        x={Math.min(454, x(upper) + 8)}
        y="64"
        textAnchor={x(upper) > 365 ? 'end' : 'start'}
        fill="#5e6982"
      >
        {number(upper)}
      </text>
    </svg>
  )
}

export function Summary({ snapshot, report: open }: { snapshot: Snapshot; report: () => void }) {
  const data = snapshot.report
  const test = data.interval
  return (
    <section className="lyp-research-summary" data-research-summary={data.kind}>
      <div className="lyp-section">
        <strong>{data.method}</strong>
        {teaching(snapshot) && <small>合成示例</small>}
      </div>
      <p>{data.direction}</p>
      <div className="lyp-research-metrics">
        <span>
          <small>{data.kind === 'paired' ? '有效配对' : '纳入行数'}</small>
          <b>
            {data.used} / {data.total}
          </b>
        </span>
        {test ? (
          <>
            <span>
              <small>{data.kind === 'regression' ? '斜率' : '均值差'}</small>
              <b>{number(test.estimate)}</b>
            </span>
            <span>
              <small>双侧 p</small>
              <b>{test.p < 0.0001 ? '<0.0001' : test.p.toFixed(4)}</b>
            </span>
          </>
        ) : (
          <span>
            <small>排除行数</small>
            <b>{data.total - data.used}</b>
          </span>
        )}
      </div>
      {test && (
        <>
          <Interval report={data} />
          <p>
            {test.confidence}% 置信区间 [{number(test.lower)}, {number(test.upper)}]，
            {test.lower <= 0 && test.upper >= 0 ? '包含' : '未包含'}零。
          </p>
        </>
      )}
      <button className="lyp-open-report" data-open-report="" onClick={open}>
        <FileText size={16} />
        <span>方法、结果与复现包</span>
        <ArrowUpRight size={15} />
      </button>
    </section>
  )
}
