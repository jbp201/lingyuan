import { markNames, stateName, type Delivery, type PublicRow } from './plan'
import { span } from './time'

export const paragraph = (value: string) => value.replace(/\r\n?|[\u2028\u2029]/g, '\n')
export const cueTitle = (data: Delivery, row: PublicRow) => {
  const values: string[] = []
  if (data.showTime) values.push(span(row.start, row.end))
  if (row.speaker) values.push(row.speaker)
  if (data.include.state) {
    values.push(stateName(row))
    if (row.pinned) values.push('星标')
    if (row.mark && data.product !== 'minutes' && data.product !== 'actions')
      values.push(markNames[row.mark])
  }
  return values.join('　·　')
}
export function plainText(data: Delivery, limit = data.rows.length, first = 0) {
  const blocks: string[] = []
  for (const row of data.rows.slice(first, first + limit)) {
    const caption = cueTitle(data, row)
    const text = [
      caption ? '[' + caption + ']' : '',
      paragraph(row.text),
      row.note ? '〔个人备注〕 ' + paragraph(row.note) : '',
    ].filter(Boolean)
    blocks.push(text.join('\n'))
  }
  return (blocks.join('\n\n') + '\n').replace(/\n/g, '\r\n')
}
export const minutes = (data: Delivery) => {
  const order = ['decision', 'action', 'question', undefined] as const
  return order
    .map((mark) => ({
      mark,
      title: mark ? markNames[mark] : '讨论原文',
      entries: data.rows.filter((r) => r.mark === mark),
    }))
    .filter((s) => s.entries.length)
}
export function intro(data: Delivery) {
  const values = [
    data.product === 'minutes' && data.rows.some((row) => row.mark) ? '按片段标记整理' : '逐段记录',
    data.rows.length.toLocaleString() + ' 段',
  ]
  if (data.showTime) values.push(span(data.start, data.end))
  return values.join('　·　')
}
