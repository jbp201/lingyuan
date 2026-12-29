import type { Attachment, ChatEntry } from './types'
import { answeredText } from './questions'
import { planBody, products, selectedTexts } from '../plans/state'

export function entryText(entry: ChatEntry) {
  return [
    answeredText(entry),
    entry.plan && planBody(entry.plan),
    entry.plan && entry.role === 'user' ? '' : entry.text,
  ]
    .filter(Boolean)
    .join('\n\n')
}
function forFollowUp(m: ChatEntry) {
  const plan = m.plan
  const outline = plan
    ? [
        '计划《' + plan.title + '》',
        plan.goal,
        ...plan.steps.map(
          (s, i) =>
            i +
            1 +
            '. ' +
            s.title +
            ' · ' +
            products[s.product] +
            (s.mark === 'skipped' ? '（已跳过）' : ''),
        ),
      ].join('\n')
    : ''
  return [answeredText(m), m.role === 'user' && plan ? '' : m.text, outline].filter(Boolean).join('\n\n')
}

type EntryFile = { entry: string; file: Attachment }

function eligible(m: ChatEntry) {
  return (
    !!(m.text || answeredText(m)) &&
    (!m.state || m.state === 'done' || (m.role === 'assistant' && m.state === 'stopped'))
  )
}

// The compose panel and the engine agree on which earlier texts are eligible.
// A more recent "this turn only" copy also hides an earlier copy of the same source.
export function earlierMaterials(log: ChatEntry[], current: Attachment[]): EntryFile[] {
  if (current.some((f) => f.analysis)) return []
  const seen = new Set(current.map((f) => f.id))
  const count = current.filter((f) => f.text).length
  const results: EntryFile[] = []
  for (let i = log.length - 1, turns = 0; i >= 0 && turns < 10 && count + results.length < 10; i--) {
    const m = log[i]
    if (!eligible(m)) continue
    turns++
    for (const f of m.attachments ?? []) {
      if (seen.has(f.id)) continue
      seen.add(f.id)
      if (!f.analysis && f.text && f.reuse !== false) results.push({ entry: m.id, file: f })
      if (count + results.length >= 10) break
    }
  }
  return results
}

// Queue entries after this turn have no access to its model input.
export function inputForTurn(log: ChatEntry[], user: ChatEntry, model: string, carry = true) {
  const at = log.findIndex((m) => m.id === user.id)
  const prior = log.slice(0, Math.max(0, at)).filter(eligible)
  const files = (user.attachments ?? []).filter((f) => !f.analysis)
  const messages = [...prior, user].map((m) => ({
    role: m.role,
    content: forFollowUp(m),
    reasoning: m.role === 'assistant' && m.model === model ? m.thinking : undefined,
    images: m.id === user.id ? files.flatMap((f) => (f.image ? [f.image] : [])) : undefined,
  }))
  const explicit = selectedTexts(log, user.planStep)
  const attached: EntryFile[] = files.filter((f) => f.text).map((file) => ({ entry: user.id, file }))
  if (user.planStep) for (const file of explicit) attached.push({ entry: user.planStep.origin, file })
  if (carry && user.usePriorMaterials !== false)
    attached.push(...earlierMaterials(prior, [...(user.attachments || []), ...explicit]))
  const materials = attached.map(({ entry, file: f }) => ({
    id: f.id,
    name:
      entry === user.id && f.work
        ? 'W' + ((user.attachments?.indexOf(f) ?? 0) + 1) + ' · ' + f.name
        : f.name,
    text: f.text!,
  }))
  const references = attached.map(({ entry, file }) => ({ entry, file: file.id }))
  const evidence = attached.flatMap(({ file }) => (file.evidence ? [file.evidence] : []))
  return { messages, materials, references, evidence }
}
