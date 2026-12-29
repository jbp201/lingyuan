import { dateValid } from '../planner/dates'
import { fresh } from '../planner/tasks'
import type { Candidate, ImportSet } from '../planner/contracts'
import type { Cue, Transcript } from './exports/model'
import { duration } from './edit'

function explicitDate(raw?: string) {
  const match = raw?.trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
  if (!match) return
  const day = [match[1], match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-')
  return dateValid(day) ? day : undefined
}
export function proposed(record: Transcript, cue: Cue): Candidate {
  const title = cue.text
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 120)
    .replace(/[\uD800-\uDBFF]$/u, '')
  const date = explicitDate(cue.due)
  const task = fresh(title, date)
  task.details = [
    '来自「' + record.title + '」 ' + duration(cue.start),
    cue.owner && '负责人　' + cue.owner,
    cue.due && '原期限　' + cue.due,
    cue.text,
  ]
    .filter(Boolean)
    .join('\n')
  task.recording = { transcript: record.id, cue: cue.id }
  return {
    task,
    needsReview: !cue.verified,
    warning: [duration(cue.start), cue.verified ? '已核对' : '发言待核对', cue.owner, cue.due]
      .filter(Boolean)
      .join(' · '),
  }
}

export function arrange(record: Transcript, cues: Cue[]): ImportSet {
  const rows = cues.filter((c) => c.mark === 'action' && c.text.trim()).map((c) => proposed(record, c))
  if (!rows.length) throw Error('请先把需要跟进的发言标记为待办。')
  if (rows.length > 300) throw Error('请按负责人或片段分批核对，一次最多 300 条待办。')
  return {
    rows,
    issues: [
      '确认后将把发言正文、文字稿标题、时间、负责人和期限写进本机日程。日程说明可在后续导出或联动时共享。不会自动发出通知或邀请。',
    ],
  }
}
