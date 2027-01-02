import type { Attachment } from '../core/types'
import { short } from '../core/app'
import type { Attempt, Mark, MarkKind, TeamCard, TeamRecord } from './contracts'
import { letters, mergeSeat, presets } from './presets'

export const markNames: Record<MarkKind, string> = { evidence: '证据', dispute: '分歧', idea: '可采纳' }
export const states = { running: '生成中', stopped: '已停止', failed: '未完成', done: '完成' }
export const caption = (record: TeamRecord) =>
  record.answerReview ? '交叉复核' : record.mode === 'models' ? '模型对比' : presets[record.preset].title
export const title = (doc: TeamRecord) => short(doc.prompt, 46) || caption(doc)
export const forSeat = (doc: TeamRecord, member: string) => doc.calls.filter((row) => row.member === member)
export const latest = (doc: TeamRecord, member: string) =>
  doc.calls.findLast((row) => row.member === member)
export const completed = (doc: TeamRecord, member: string) =>
  doc.calls.findLast((row) => row.member === member && row.state === 'done' && row.text.trim())
export const byId = (doc: TeamRecord, id?: string) => doc.calls.find((row) => row.id === id)
export const deliveryText = (doc: TeamRecord) =>
  doc.delivery ? (doc.drafts[doc.delivery] ?? byId(doc, doc.delivery)?.text ?? '') : ''
export const roleName = (doc: TeamRecord, call: Attempt) =>
  call.member === mergeSeat
    ? '综合稿'
    : (letters[doc.members.findIndex((member) => member.id === call.member)] ?? '') + ' · ' + call.role
export const version = (doc: TeamRecord, call: Attempt) =>
  forSeat(doc, call.member).findIndex((item) => item.id === call.id) + 1
export const label = (doc: TeamRecord, call: Attempt) =>
  roleName(doc, call) + ' / 第 ' + version(doc, call) + ' 版'
export function summary(doc: TeamRecord): TeamCard {
  return {
    id: doc.id,
    ...(doc.answerReview ? { forAnswer: doc.answerReview.target } : {}),
    mode: doc.mode,
    preset: doc.preset,
    title: title(doc),
    updated: doc.updated,
    running: doc.calls.filter((row) => row.state === 'running').length,
    answers: doc.calls.filter((row) => row.state === 'done').length,
    hasDelivery: !!deliveryText(doc),
  }
}

export function checkMaterials(input: Attachment[]): Attachment[] {
  if (input.length > 8) throw new Error('每次协作最多附上 8 份材料。')
  let chars = 0,
    bytes = 0
  const result = input.map((file) => {
    if (!file.text?.trim() && !file.image) throw new Error(file.name + ' 没有可用的文字或图像。')
    if (file.image && !/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(file.image))
      throw new Error('只支持本机图片。')
    chars += file.text?.length ?? 0
    bytes += file.image?.length ?? 0
    return {
      id: file.id,
      name: file.name,
      size: file.size,
      text: file.text,
      image: file.image,
      kind: file.kind,
    }
  })
  if (chars > 300_000) throw new Error('文字材料合计超过 30 万字，请移除部分文件或改用摘录。')
  if (bytes > 8 * 1024 * 1024) throw new Error('当前图片合计超过 6 MiB，请压缩后重试。')
  if (new Set(result.map((item) => item.id)).size !== result.length) throw new Error('这份材料已经加入。')
  return result
}
export const references = (doc: TeamRecord) => doc.attachments.filter((item) => item.text)
export function citations(text: string) {
  return [...new Set(Array.from(text.matchAll(/\[D([1-9]\d{0,3})\]/g), (match) => Number(match[1])))]
}
export type Topic = 'full' | 'reasons' | 'concerns'
export function excerpt(text: string, topic: Topic) {
  if (topic === 'full') return text
  const header =
    topic === 'reasons'
      ? /依据|证据|来源|引用|evidence|sources?/i
      : /保留|风险|限制|分歧|疑问|局限|风险|异议|risk|limit|uncertaint|caveat/i
  const included: string[] = []
  let section = false
  let code = false
  for (const line of text.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) code = !code
    if (!code && /^#{1,3}\s/.test(line)) section = header.test(line)
    if (section || (!code && (topic === 'reasons' ? /\[D\d+\]/.test(line) : header.test(line))))
      included.push(line)
  }
  return included.join('\n').trim()
}

export function compared(doc: TeamRecord) {
  const parts = ['# ' + caption(doc), '## 共同问题', doc.prompt]
  if (doc.attachments.length) {
    const sources = references(doc).map((item, i) => '[D' + (i + 1) + '] ' + item.name)
    parts.push(
      '## 材料目录',
      ...sources,
      ...doc.attachments.filter((i) => i.image).map((item) => '图片 · ' + item.name),
    )
  }
  for (const member of doc.members) {
    for (const answer of forSeat(doc, member.id)) {
      parts.push(
        '## ' + label(doc, answer),
        [answer.channel, answer.model, states[answer.state]].join(' · '),
      )
      // Per-member tasks stay in the corresponding local call, not in a
      // comparison export or the shared draft made from that export.
      if (answer.instruction && !answer.consult) parts.push('追加要求\n\n' + answer.instruction)
      if (answer.text) parts.push(answer.text)
      if (answer.error) parts.push('> ' + answer.error)
      if (answer.warning) parts.push('> ' + answer.warning)
    }
  }
  if (doc.marks.length) parts.push('## 审阅摘录', ...doc.marks.map((mark) => marked(doc, mark)))
  if (deliveryText(doc)) parts.push('## 当前文稿', deliveryText(doc))
  return parts.join('\n\n')
}
export function marked(doc: TeamRecord, mark: Mark) {
  const source = byId(doc, mark.attempt)
  return [
    '[' + markNames[mark.kind] + '] ' + (source ? label(doc, source) : '历史意见'),
    mark.excerpt
      .split('\n')
      .map((line) => '> ' + line)
      .join('\n'),
    mark.note,
  ]
    .filter(Boolean)
    .join('\n\n')
}
