import { Check } from 'lucide-react'
import { Button } from '../../shared'
import {
  choices,
  labels,
  limits,
  reasonRequired,
  type Choice,
  type Protocol,
  type Round,
  type Vote,
} from './model'
import { Field } from './pieces'

export type Draft = { choice?: Choice; reason: string; note: string; study: string }
export const fromVote = (value?: Vote, study = ''): Draft => ({
  choice: value?.choice,
  reason: value?.reason || '',
  note: value?.note || '',
  study,
})
export function chooseVote(d: Draft, choice: Choice): Draft {
  return { ...d, choice, reason: choice === d.choice ? d.reason : '' }
}
export function StudyField({
  code,
  value,
  change,
}: {
  code: string
  value: string
  change: (v: string) => void
}) {
  return (
    <div className="lysc-stack lysc-compact">
      <Field
        label="研究标识"
        value={value}
        change={change}
        max={limits.study}
        help="同一研究的不同报告用相同标识"
      />
      <div className="lysc-line">
        <small className="lyx-flex">若报告涉及多个研究，可用顿号分隔。留空时暂不推定研究数。</small>
        <Button tone="outline" onClick={() => change(code)}>
          用本条编号
        </Button>
      </div>
    </div>
  )
}
interface Props {
  rules: Protocol
  round: Round
  value: Draft
  change: (v: Draft) => void
  study?: string
  comment?: boolean
}
export function VoteForm({ rules, round, value: d, change, study, comment = true }: Props) {
  const codes =
    d.choice === 'missing'
      ? ['暂无获取渠道', '未获访问许可', '原始链接失效', '联系作者未获回复']
      : rules.reasons
  return (
    <>
      <div className="lysc-choices" role="group" aria-label="本条判断">
        {choices(round).map((choice, i) => (
          <button
            key={choice}
            data-choice={choice}
            aria-pressed={d.choice === choice}
            onClick={() => change(chooseVote(d, choice))}
          >
            <span>{i + 1}</span>
            {labels[choice]}
            {d.choice === choice && <Check size={15} />}
          </button>
        ))}
      </div>
      {round === 'full' && (
        <small>已取得全文才能纳入、排除或标记待核实。未取得时请选择「未获取」或暂不判断。</small>
      )}
      {d.choice && reasonRequired(d.choice) && (
        <>
          <Field
            label={d.choice === 'missing' ? '未获取的主要理由' : '主要排除理由'}
            value={d.reason}
            change={(reason) => change({ ...d, reason })}
            max={limits.reason}
            help="填写一项主要理由，或在下方选用"
          />
          {!!codes.length && (
            <div className="lysc-reasons">
              {codes.map((code) => (
                <button
                  key={code}
                  aria-pressed={code === d.reason}
                  onClick={() => change({ ...d, reason: code })}
                >
                  {code}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {d.choice === 'include' && study && (
        <StudyField code={study} value={d.study} change={(s) => change({ ...d, study: s })} />
      )}
      {comment && (
        <Field
          label="判断说明"
          rows={3}
          value={d.note}
          change={(note) => change({ ...d, note })}
          max={limits.note}
          help={round === 'title' ? '待核实之处或判断依据' : '建议记录原文页码和具体依据'}
        />
      )}
    </>
  )
}
