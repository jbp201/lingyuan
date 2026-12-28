import { data, newChat, scope, show, toast, ui } from '../core/app'
import type { Note } from '../core/types'
import { indexNote, indexWork, noteId as keyOfNote, studioId } from './indexer'
import { availability } from './freshness'
import { chosenSources } from './storage'

export async function chatAbout(source: Note | string, owner: string) {
  if (scope() !== owner) return
  const { page, noteId } = ui()
  const key = typeof source === 'string' ? studioId(source) : keyOfNote(source.id)
  const current = await chosenSources(owner, [key])
  const [index] = await availability(owner, current, data().notes)
  if (scope() !== owner) return
  const item =
    index?.status === 'ready'
      ? index.source
      : typeof source === 'string'
        ? await indexWork(source, { scope: owner })
        : await indexNote(source, { scope: owner })
  if (scope() !== owner || ui().page !== page || ui().noteId !== noteId) return
  newChat('', { project: item.project, mode: 'chat' })
  show({ knowledgeIds: [item.id] })
  toast('已索引 ' + item.count + ' 段。输入问题后可勾选原文。')
}
