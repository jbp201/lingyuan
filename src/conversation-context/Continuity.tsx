import { ChevronDown } from 'lucide-react'
import type { ContextMeasure } from '../engine/contracts'
import { number } from './policy'

type Carry = NonNullable<ContextMeasure['continuation']>
type Mode = Carry['groups'][number]
const labels: Record<Mode, string> = {
  full: '原调用与结果',
  short: '保留调用，缩短结果',
  receipt: '仅带操作回执',
  brief: '仅带简述',
  omitted: '略去工具记录',
}
function sections(groups: Mode[]) {
  const rows: { mode: Mode; first: number; last: number }[] = []
  groups.forEach((mode, i) => {
    const last = rows.at(-1)
    if (last?.mode === mode) last.last = i + 1
    else rows.push({ mode, first: i + 1, last: i + 1 })
  })
  return rows
}
export default function Continuity({ measure: m }: { measure: ContextMeasure }) {
  const c = m.continuation
  if (!c?.groups?.length)
    return m.tools || m.briefs || m.skipped ? (
      <small>
        本轮操作记录 · 原组 {m.tools}，简述 {m.briefs}，略去 {m.skipped}。
      </small>
    ) : null
  const folded = c.argumentChars - c.carriedArgumentChars
  const messages = [
    c.supplements ? '已带入 ' + c.supplements + ' 次用户补充' : '',
    c.deliveries ? c.deliveries + ' 次交付只带回执' : '',
    c.checks ? c.checks + ' 次项目检查保留结果' : '',
    c.answers ? '保留 ' + c.answers + ' 次问答回执' : '',
    c.unsuccessful ? c.unsuccessful + ' 次未成功操作保留状态' : '',
    c.clipped ? '工具结果节选' : '',
    m.briefs ? m.briefs + ' 组仅有简述' : '',
    m.skipped ? '略去 ' + m.skipped + ' 组' : '',
  ].filter(Boolean)
  return (
    <details className="ly-cctx-note ly-cctx-chain">
      <summary>
        <span>{messages.length ? messages.join(' · ') : '按原组带入 ' + c.groups.length + ' 组操作'}</span>
        <ChevronDown size={15} />
      </summary>
      <div>
        {sections(c.groups).map(({ first, last, mode }) => (
          <div key={first}>
            <span>
              第 {first}
              {last > first ? '–' + last : ''} 组
            </span>
            <span>{labels[mode]}</span>
          </div>
        ))}
        <small>
          按执行先后排列，同一批调用与结果为一组。原组指交给上下文规划的内容，工具自身也可能限制返回长度。
        </small>
        {c.argumentChars > 0 && (
          <small>
            工具参数原有 {number(c.argumentChars)} 字符，本次随原调用带入 {number(c.carriedArgumentChars)}{' '}
            字符。{folded > 0 ? '未带入的参数不在此保存副本。' : ''}
          </small>
        )}
        {c.clipped > 0 && (
          <small>
            工具结果原有 {number(c.resultChars)} 字符，节选减少 {number(c.clipped)} 字符。中间内容没有带入。
          </small>
        )}
        {c.supplements > 0 && (
          <small>补充要求随本次请求保留，共 {number(c.supplementChars)} 字符，含补充标记。</small>
        )}
        {c.deliveries > 0 && (
          <small>只沿用已成功操作的回执，不重放写入。交付到对话与写入项目请以原操作记录为准。</small>
        )}
        {!!c.checks && (
          <small>项目检查仅保留当时的任务名、执行状态、退出码和可核对的统计。后续修改需要另行验证。</small>
        )}
      </div>
    </details>
  )
}
