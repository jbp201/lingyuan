import { markNames, stateName, type Delivery, type PublicRow } from './plan'
import { timecode } from './time'

export type Column = {
  name: string
  width: number
  get: (r: PublicRow, index: number) => string | number
  status?: boolean
}
export function columns(data: Delivery): Column[] {
  const actions = data.product === 'actions'
  const cols: Column[] = [
    { name: '序号', width: 9, get: (_, i) => i + 1 },
    { name: '开始时间', width: 19, get: (r) => timecode(r.start) },
    { name: '结束时间', width: 19, get: (r) => timecode(r.end) },
  ]
  if (!actions) cols.push({ name: '时长（毫秒）', width: 16, get: (r) => r.end - r.start })
  if (data.include.speaker) cols.push({ name: '发言人', width: 18, get: (r) => r.speaker || '' })
  cols.push({ name: actions ? '行动项原文' : '原文', width: 54, get: (r) => r.text })
  if (actions || data.include.owner) cols.push({ name: '负责人', width: 18, get: (r) => r.owner || '' })
  if (actions || data.include.due) cols.push({ name: '期限', width: 20, get: (r) => r.due || '' })
  if (actions)
    cols.push(
      { name: '跟进状态', width: 15, get: () => '', status: true },
      { name: '跟进说明', width: 32, get: () => '' },
    )
  else cols.push({ name: '校对后文字', width: 48, get: () => '' })
  if (data.include.state) {
    cols.push({ name: '核对状态', width: 15, get: stateName })
    if (!actions)
      cols.push(
        { name: '星标', width: 10, get: (r) => (r.pinned ? '是' : '') },
        { name: '会议标记', width: 17, get: (r) => (r.mark ? markNames[r.mark] : '') },
      )
  }
  if (data.include.score) cols.push({ name: '识别分数（0–1）', width: 20, get: (r) => r.score ?? '' })
  if (data.include.note) cols.push({ name: '个人备注', width: 34, get: (r) => r.note || '' })
  return cols
}
