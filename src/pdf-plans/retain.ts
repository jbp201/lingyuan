import { data, id, replaceThread, saveLocal, scope, threadById, update } from '../core/app'
import type { Artifact, ChatEntry, Thread } from '../core/types'
import { maxFile, type Source } from '../assemble/pages'
import { part, type Bundle } from './files'
import type { Task } from './work'
import type { Receipt } from './agent'
import { describePart, expression, type Plan } from './plan'

export type Proposal = {
  plan: Plan
  sources: Source[]
  request: string
  receipt?: Receipt
  edited?: boolean
  issue?: string
}
export type Saved = {
  items: { position: number; work: Artifact }[]
  thread?: string
}
export type Choice = { positions: number[]; thread: boolean; request: boolean }
export const tooLarge = '科研办公每个 PDF 最多 50 MB。可先保存文件，或返回缩小选取范围。'

/** A private, independent record. Never append to the current conversation,
 * carry its attachments, or copy model output, auth fields or source handles. */
function localThread(proposal: Proposal, bundle: Bundle, choice: Choice, items: Saved['items']): Thread {
  const { receipt, plan, sources, request, edited } = proposal
  const now = Date.now()
  const labels = sources.map((s) => s.id + ' ' + s.count + ' 页').join('、')
  const user: ChatEntry = {
    id: id(),
    role: 'user',
    text: choice.request ? request : '本机处理 PDF · ' + labels,
    at: bundle.created,
  }
  const already = !!receipt && data().threads.some((t) => t.entries.some((m) => m.id === receipt.id))
  const details = items.map(({ position }) => {
    const sheets = plan.parts[position]
    return '第 ' + (position + 1) + ' 份（' + sheets.length + ' 页） · ' + describePart(sheets)
  })
  const compact = details.join('\n\n')
  const recipe = expression({ ...plan, parts: items.map(({ position }) => plan.parts[position]) })
  const summary = compact.length > 7000 ? '此次保留的页序代码\n\n' + recipe : compact
  const method = receipt ? (edited ? '模型建议后在本机调整' : '模型建议，经本机确认') : '本机排页'
  const assistant: ChatEntry = {
    id: receipt && !already ? receipt.id : id(),
    role: 'assistant',
    at: now,
    state: 'done',
    text: [
      method + '。已在科研办公中另存 ' + items.length + ' 份 PDF，原件未改动。',
      proposal.issue,
      labels,
      summary,
      '副本不含批注、链接、书签和阅读笔记，请核对敏感内容。',
    ]
      .filter(Boolean)
      .join('\n\n'),
    info: already ? '沿用已有模型建议，没有再次调用。用量计在首次保存的本机记录中。' : undefined,
    artifacts: items.map((x) => x.work),
    model: receipt?.rounds.at(-1)?.model || receipt?.model,
    routeName: receipt?.routeName,
    requestProtocol: receipt?.protocol,
    duration: receipt && !already ? receipt.duration : undefined,
    usage: receipt && !already ? receipt.usage : undefined,
    rounds: receipt && !already ? receipt.rounds : undefined,
  }
  return {
    id: id(),
    created: bundle.created,
    updated: now,
    title: 'PDF · ' + bundle.stem,
    entries: [user, assistant],
    private: true,
    mode: 'chat',
    composerMode: 'auto',
    usePriorMaterials: false,
  }
}

export function checkedPositions(bundle: Bundle, choice: Choice) {
  const { positions } = choice
  if (
    !positions.length ||
    new Set(positions).size !== positions.length ||
    positions.some((i) => !Number.isInteger(i) || !bundle.titles[i])
  )
    throw Error('请核对要保留的份号。')
  if (positions.some((i) => bundle.sizes[i] > maxFile)) throw Error(tooLarge)
  return positions
}

/** Add only new works. If a write fails or is cancelled, remove the fresh
 * copies we made, preserving any that have already been edited elsewhere. */
export async function retain(
  proposal: Proposal,
  bundle: Bundle,
  choice: Choice,
  task: Task,
): Promise<Saved> {
  task.check()
  const selected = checkedPositions(bundle, choice)
  const [{ createWork, loadWork, removeWork }, { fileContent }] = await Promise.all([
    import('../studio/library'),
    import('../studio/ingest'),
  ])
  const items: Saved['items'] = []
  let thread: Thread | undefined
  try {
    for (const [i, position] of selected.entries()) {
      task.check()
      task.report('另存 PDF 作品', i + 1, selected.length)
      const file = part(bundle, position)
      const content = await fileContent(file)
      if (content.kind !== 'pdf') throw Error('没有可导入的 PDF。')
      task.check()
      const work = await createWork(file.name.slice(0, -4), content, task.owner, {
        bytes: file.bytes,
        duplicateOnConflict: true,
      })
      items.push({
        position,
        work: {
          id: work.id,
          title: work.title,
          kind: 'pdf',
          pageCount: proposal.plan.parts[position].length,
        },
      })
    }
    task.check()
    if (choice.thread) {
      task.report('保存本机对话', undefined, undefined, false)
      thread = localThread(proposal, bundle, choice, items)
      replaceThread(thread)
      await saveLocal()
    }
    return { items, thread: thread?.id }
  } catch (error) {
    let pending = false
    if (thread) {
      const stored = threadById(thread.id)
      if (scope() === task.owner && stored === thread)
        update((s) => ({ threads: s.threads.filter((t) => t.id !== thread!.id) }))
      else if (stored) pending = true
    }
    if (!pending)
      for (const { work } of items) {
        try {
          const item = await loadWork(work.id, task.owner)
          if (item.revision === 1 && item.kind === 'pdf') await removeWork(work.id, task.owner)
          else pending = true
        } catch {
          pending = true
        }
      }
    if (pending) throw Error('保存未完成。部分新副本可能已保留，请到科研办公核对。')
    throw error
  }
}
