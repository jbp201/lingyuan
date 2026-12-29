import { scope, openStudio } from '../core/app'
import { platform } from '../platform'
import { createWork, flushStudioItem, loadWork, openEditor } from '../studio/library'
import { blankPaper, type Work, type Paper } from '../studio/model'
import { waitForDeparture } from '../studio/recovery'
import { Draft } from '../studio/session'
import { associated, remember, type Link, type Origin } from './records'
import { packetFile, type Packet, type Request, type Reply } from './packet'
import { merge, type ReviewRow } from './compare'

export function current(owner: string) {
  if (scope() !== owner) throw Error('资料空间已切换。请返回原账号继续。')
}
export async function manuscript(owner: string, id: string) {
  current(owner)
  await waitForDeparture(owner)
  await flushStudioItem(id, owner)
  const work = await loadWork(id, owner)
  current(owner)
  if (work.kind !== 'document' || work.content.kind !== 'document') throw Error('未能找到原文稿。')
  return work as Work<Paper>
}
export async function editCopy(owner: string, packet: Request) {
  const found = await associated(owner, packet)
  if (found) return (await manuscript(owner, found.work)).id
  current(owner)
  const copy = await createWork('返修稿 · ' + packet.title, blankPaper(packet.base), owner)
  current(owner)
  await remember(owner, { side: 'away', work: copy.id, request: packet, comment: '' })
  return copy.id
}
export async function saveReply(owner: string, packet: Packet) {
  current(owner)
  const text = packet.kind === 'reply' ? packet.revised : packet.base
  const copy = await createWork(packet.title + ' · 单独存稿', blankPaper(text), owner)
  current(owner)
  return copy.id
}
export function showPaper(work: string, close: () => void) {
  close()
  openStudio({ kind: 'document', itemId: work })
}
export async function verifyVersion(owner: string, work: Work<Paper>) {
  const fresh = await manuscript(owner, work.id)
  if (fresh.revision !== work.revision || fresh.content.text !== work.content.text)
    throw Error('文稿刚刚有变动。请重新打开返修单，核对最新差异。')
}
export async function savePacket(
  owner: string,
  item: Link,
  packet: Packet,
  send: boolean,
  close: () => void,
) {
  current(owner)
  const file = packetFile(packet)
  await remember(owner, item)
  current(owner)
  if (send) {
    const { beginSend } = await import('../ui/Reach')
    current(owner)
    close()
    beginSend({ file })
  } else {
    const bytes = new Uint8Array(await file.arrayBuffer())
    current(owner)
    await platform.saveFile(file.name, file.type, bytes)
  }
}
export async function writeBack(
  owner: string,
  work: Work<Paper>,
  link: Origin,
  packet: Reply,
  rows: ReviewRow[],
  choices: Map<number, string>,
) {
  const active = await associated(owner, packet)
  if (!active || active.work !== work.id) throw Error('本机已移除这张返修单的关联。')
  const { merged, count } = merge(work.content, rows, choices)
  await verifyVersion(owner, work)
  const editor = openEditor(work.id, owner)
  const latest = editor?.read().work
  if (
    latest &&
    (latest.revision !== work.revision ||
      latest.content.kind !== 'document' ||
      latest.content.text !== work.content.text)
  )
    throw Error('原文稿已改动，请重新打开回稿。')
  const draft = editor || new Draft(work, owner)
  draft.change(merged)
  await draft.flush()
  current(owner)
  try {
    await remember(owner, { ...link, last: { at: Date.now(), count } })
    return { count, recorded: true }
  } catch {
    return { count, recorded: false }
  }
}
