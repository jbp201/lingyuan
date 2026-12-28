import { createTwoFilesPatch } from 'diff'
import type { FilePatch, ChangePlan } from './contracts'

export function fileDiff(change: FilePatch) {
  const text = createTwoFilesPatch(
    change.before === null ? '/dev/null' : 'a/' + change.path,
    'b/' + change.path,
    change.before ?? '',
    change.text,
    '',
    '',
    { context: 3, timeout: 220, maxEditLength: 4000 },
  )
  if (text) return text
  return [
    '--- ' + change.path,
    '+++ ' + change.path,
    '@@ -1,' + (change.before?.split('\n').length ?? 0) + ' +1,' + change.text.split('\n').length + ' @@',
    ...(change.before?.split('\n').map((line) => '-' + line) ?? []),
    ...change.text.split('\n').map((line) => '+' + line),
  ].join('\n')
}

export function reviewText(plan: ChangePlan) {
  const patches = plan.files.map(fileDiff)
  if (patches.reduce((n, s) => n + s.length, 0) > 180_000)
    throw new Error('差异过长，无法完整展示。请拆分为更小的修改。')
  return patches.join('\n')
}
