import type { Attachment } from '../core/types'
import { selectionLabel, selectionText, type WorkSelection } from './selection'
import type { Editable } from './follow'
import { scope } from '../core/app'
import { contentText, flushStudioItem, loadWork } from '../studio/library'
import type { Deck, Work, Paper, Workbook } from '../studio/model'

export type WorkSource = Work<Paper | Deck | Workbook>
export async function currentSource(item: Editable, owner: string): Promise<WorkSource> {
  await flushStudioItem(item.id, owner)
  if (owner !== scope()) throw Error('账号已切换，请重新选择作品。')
  const work = await loadWork(item.id, owner)
  if (owner !== scope() || work.content.kind !== item.kind) throw Error('这份作品已改变，请重新选择。')
  return work as WorkSource
}

export function forRevision(
  work: WorkSource,
  owner: string,
  includeNotes: boolean,
  selection?: WorkSelection,
): Attachment {
  const content = work.content
  const notes = content.kind === 'slides' && includeNotes
  const full = selection
    ? selectionText(content, selection, notes)
    : content.kind === 'slides'
      ? content.slides
          .map((s, i) =>
            [
              '## 第 ' + (i + 1) + ' 页 · ' + s.layout,
              '标题：' + s.title,
              s.kicker && '章节：' + s.kicker,
              s.subtitle && '副标题：' + s.subtitle,
              '正文：\n' + s.body,
              s.source && '来源：' + s.source,
              s.image && '本页有配图（只保留原图，不发送图片）',
              notes && s.notes && '讲者备注：' + s.notes,
            ]
              .filter(Boolean)
              .join('\n'),
          )
          .join('\n\n')
      : content.kind === 'document'
        ? content.text
        : contentText(content)
  if (!full.trim()) throw Error('这份作品暂无可修订的文字。')
  if (full.length > 100000) throw Error('作品较长，建议从编辑器选择要修改的段落或表格范围。')
  return {
    id: work.id,
    name: (work.title || '未命名作品') + (selection ? ' · ' + selectionLabel(selection) : ''),
    kind: 'studio',
    text: full,
    size: new TextEncoder().encode(full).byteLength,
    reuse: false,
    work: {
      owner,
      kind: content.kind,
      revision: work.revision,
      focused: true,
      includeNotes: notes,
      selection,
    },
  }
}
