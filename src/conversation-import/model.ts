import type { Thread } from '../core/types'
import type { ImportedChat } from './parser'

export type Origin = ImportedChat['source']
export const sourceName = (source: Origin) => (source === 'chatgpt' ? 'ChatGPT' : 'DeepSeek')
export type ArchiveStamp = { source: Origin; key: string; revision: string; imported: number }
export type Candidate = ImportedChat & { revision: string }

export function existing(threads: readonly Thread[]) {
  const copies = new Map<string, Map<string, string>>()
  for (const thread of threads) {
    const mark = thread.archiveStamp
    if (!mark || thread.origin) continue
    const revisions = copies.get(mark.key) || new Map<string, string>()
    revisions.set(mark.revision, thread.id)
    copies.set(mark.key, revisions)
  }
  return copies
}

export function prepareImports(
  threads: readonly Thread[],
  rows: readonly Candidate[],
  carry: boolean,
  stamp: number,
) {
  const prior = existing(threads)
  const keys = new Set<string>()
  const additions: Thread[] = []
  for (const chat of rows) {
    if (keys.has(chat.key) || prior.get(chat.key)?.has(chat.revision)) continue
    if (!chat.messages.length || !/^[0-9a-f]{64}$/.test(chat.key) || !/^[0-9a-f]{64}$/.test(chat.revision))
      throw Error('对话记录发生变化，请重新选择原文件。')
    keys.add(chat.key)
    const created = chat.created > 0 ? Math.min(stamp, chat.created) : stamp
    const updated = chat.updated > 0 ? Math.min(stamp, Math.max(created, chat.updated)) : created
    additions.push({
      id: crypto.randomUUID(),
      title: chat.title,
      created,
      updated,
      private: true,
      usePriorMaterials: false,
      mode: 'chat',
      composerMode: 'chat',
      historyRange: carry ? undefined : 'single',
      archiveStamp: { source: chat.source, key: chat.key, revision: chat.revision, imported: stamp },
      entries: chat.messages.map(({ role, text, at }) => ({
        id: crypto.randomUUID(),
        role,
        text,
        at: at > 0 ? Math.min(stamp, at) : created,
        state: 'done',
        mode: 'chat',
        composerMode: 'chat',
        contextForeign: true,
        importedFrom: chat.source,
      })),
    })
  }
  return additions
}

export type ParseResult = {
  rows: Candidate[]
  skipped: number
  omitted: number
  truncated: boolean
  duplicates: number
  failed: number[]
}

export type Packet =
  | { status: 'reading'; current: number }
  | { status: 'ok'; value: ParseResult }
  | { status: 'failed'; message: string }
