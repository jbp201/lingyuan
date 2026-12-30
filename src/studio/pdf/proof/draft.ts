import { openThread, scope, show, threadById, ui, useStoreStatus } from '../../../core/app'
import { useDraftList } from '../../../core/drafts'
import { flushStudioItem, loadWork } from '../../library'
import { localThread, type Quote, type Route } from './target'

export function quoteText(title: string, q: Quote, question = '') {
  const source = '《' + title.replace(/[\p{Cc}]/gu, ' ').trim() + '》 · PDF 第 ' + q.page + ' 页'
  const kind = q.layer === 'pdf' ? '原始文字层' : 'OCR 识别文字，需对照原页'
  return [
    source +
      '（' +
      kind +
      '）\n' +
      q.text
        .split(/\r\n?|\n/)
        .map((v) => '> ' + v)
        .join('\n'),
    question.trim(),
  ]
    .filter(Boolean)
    .join('\n\n')
}

function check(owner: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (scope() !== owner || !useStoreStatus.getState().ready || ui().page !== 'studio')
    throw Error('本机工作区已切换，未写入草稿。')
}
function origin(owner: string, route: Route) {
  const t = threadById(route.thread)
  if (route.owner !== owner || !localThread(t) || t.created !== route.created)
    throw Error('原对话已移除或不再是可用的本机对话，未写入草稿。')
  return t
}

/** No runner call, permission change or synthetic attachment. Restore the
 * same thread (including its attachments) before appending only the quote. */
export async function sendToDraft(
  owner: string,
  id: string,
  q: Quote,
  text: string,
  signal: AbortSignal,
  route?: Route,
  newDraft?: (text: string) => void,
) {
  check(owner, signal)
  if (route) origin(owner, route)
  await flushStudioItem(id, owner)
  check(owner, signal)
  const work = await loadWork(id, owner)
  check(owner, signal)
  if (
    work.content.kind !== 'pdf' ||
    (q.layer === 'ocr' && !work.content.ocr?.[q.page]?.startsWith(q.text, q.at))
  )
    throw Error('原件或识别文字已变化，请重新打开原页核对。')
  if (!route) {
    if (!newDraft) throw Error('当前无法打开新对话。')
    newDraft(text)
    return
  }
  const t = origin(owner, route)
  const previous = useDraftList.getState().items.find((d) => d.key === t.id)?.value.draft ?? ''
  if (previous.length + text.length + 2 > 60_000) throw Error('原草稿较长，请缩短选区或复制摘录。')
  openThread(t.id)
  const now = ui()
  if (now.page !== 'thread' || now.thread !== t.id || scope() !== owner)
    throw Error('对话已切换，未写入草稿。')
  show({ draft: now.draft + (now.draft ? '\n\n' : '') + text })
  requestAnimationFrame(() => {
    if (scope() === owner && ui().thread === t.id)
      document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()
  })
}
