import { scope, useStoreStatus } from '../../core/app'
import { flushStudioItem, loadWork } from '../../studio/library'
import { fileStem, type Paper, type Work } from '../../studio/model'
import { layoutOf } from '../../studio/documents/layout'
import { outlineOf, planFor } from '../../studio/documents/thesis/plan'
import { validThesis } from '../../studio/documents/thesis/schema'
import { labelOf, type LayoutId } from './presets'

export type Source = Work<Paper>
export type Choice = {
  key: string
  label: string
  preset?: LayoutId
  fields?: string[]
  warnings?: string[]
}
export type ReadyWord = Awaited<ReturnType<typeof import('../../studio/documents/docx-export').prepareWord>>

export function guard(owner: string, alive = true) {
  const status = useStoreStatus.getState()
  if (!alive || !status.ready || status.scope !== owner || scope() !== owner)
    throw Error('本机资料空间已切换，请重新打开文稿。')
}

export async function loadDocument(owner: string, id: string) {
  guard(owner)
  await flushStudioItem(id, owner)
  guard(owner)
  const work = await loadWork(id, owner)
  guard(owner)
  if (work.kind !== 'document' || work.content.kind !== 'document') throw Error('没有找到这份本机文稿。')
  if (!work.content.text.trim()) throw Error('文稿还没有正文，请先打开文稿补充内容。')
  if (work.content.layout?.thesis && !validThesis(work.content.layout.thesis))
    throw Error('原文稿的排版设置不完整，请先在文稿工作台检查。')
  return { ...work, content: work.content }
}

export function copyName(title: string, choice: Choice, comments = false) {
  const raw =
    title
      .trim()
      .replace(/\.docx$/i, '')
      .trim() || '文稿'
  const tag = choice.preset ? labelOf(choice.preset) + '版' : '排版副本'
  const stem = fileStem(raw)
    .slice(0, 80)
    .replace(/[\uD800-\uDBFF]$/u, '')
  return stem + ' · ' + tag + (comments ? ' · 含批注' : '')
}

export function checkFormat(paper: Paper) {
  const layout = layoutOf(paper)
  const outline = outlineOf(paper.text)
  if (layout.thesis) {
    const plan = planFor(outline, layout.thesis)
    if (plan.error) return plan.error
  }
  return ''
}

export function description(paper: Paper) {
  const layout = layoutOf(paper)
  const fixed = layout.thesis?.rules.fixedLine
  return [
    layout.font + ' ' + layout.points + ' 磅',
    fixed ? '固定行距 ' + fixed + ' 磅' : paper.lineSpacing + ' 倍行距',
    layout.thesis?.rules.table === 'three' ? '三线表' : '网格表',
  ].join(' · ')
}
