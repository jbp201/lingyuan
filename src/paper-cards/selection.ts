import type { ChatEntry } from '../core/types'
import type { CitationStyle, Source } from '../studio/model'
import { newSource } from '../studio/research/exchange'
import { sourceUrl } from '../studio/research/citations'
import { scope, useStoreStatus, patchThread, threadById, saveLocal } from '../core/app'
import { maxMessageSize, type AcceptedPaper, type PaperRow, type Publication } from './model'
import { paperRows, usable } from './results'
import { flagLabel, publication, ready } from './record'

export function assertOwner(owner: string) {
  if (!owner || owner !== scope() || !useStoreStatus.getState().ready)
    throw Error('本机工作区已切换，请重新打开题录。')
}
export function currentEntry(owner: string, threadId: string, entry: ChatEntry) {
  assertOwner(owner)
  const thread = threadById(threadId)
  const current = thread?.entries.find((m) => m.id === entry.id)
  if (
    !thread ||
    thread.origin ||
    !current ||
    current.role !== 'assistant' ||
    current.text !== entry.text ||
    current.at !== entry.at ||
    current.paperHits !== entry.paperHits ||
    current.paperChecks !== entry.paperChecks ||
    current.state === 'review' ||
    current.state === 'running' ||
    current.state === 'queued' ||
    current.origin ||
    current.windowTask ||
    current.sentBy
  )
    throw Error('当前回答已更改或移除，请重新打开。')
  return current
}

/** Local only. The answer, the original search results, execution history
 * and any existing bibliography remain unchanged. */
export async function acceptCheck(
  owner: string,
  threadId: string,
  entry: ChatEntry,
  doi: string,
  result?: { record: Publication; at: number },
) {
  const current = currentEntry(owner, threadId, entry)
  if (!paperRows(current).rows.some((r) => r.doi === doi)) throw Error('当前回答中已找不到该 DOI。')
  const before = current.paperChecks
  const after: AcceptedPaper[] = (Array.isArray(before) ? before : []).filter(
    (r) => r?.record?.doi && r.record.doi !== doi,
  )
  if (result) {
    const record = publication(result.record)
    if (!ready(record) || record.doi !== doi)
      throw Error('核对结果与所选 DOI 不一致，或作者、年份仍不完整。')
    after.push({ source: 'crossref-doi-v1', runId: entry.id, at: result.at, record })
    if (JSON.stringify(after).length > maxMessageSize)
      throw Error('本条回答保存的核对记录较多，请将已有记录另存文献库。')
  }
  patchThread(threadId, (t) => ({
    entries: t.entries.map((m) => (m.id === entry.id ? { ...m, paperChecks: after } : m)),
  }))
  try {
    await saveLocal()
    assertOwner(owner)
  } catch (e) {
    if (scope() === owner)
      patchThread(threadId, (t) => ({
        entries: t.entries.map((m) =>
          m.id === entry.id && m.paperChecks === after ? { ...m, paperChecks: before } : m,
        ),
      }))
    throw e
  }
}

export function selectedRows(rows: PaperRow[], chosen: Set<string>) {
  const selected = rows.filter((row) => chosen.has(row.doi))
  return {
    selected,
    available: selected.filter((r) => usable(r)),
    pending: selected.filter((r) => !usable(r)),
  }
}
export function sourceOf(record: Publication): Source {
  const clean = publication(record)
  if (!ready(clean)) throw Error('题录缺少作者或年份，请核对后再用。')
  const source: Source = { ...newSource(), ...clean, provenance: 'Crossref', authors: [...clean.authors] }
  source.url = sourceUrl(source)
  const warning = flagLabel(clean)
  if (warning) source.notes = warning + '，请核对原始发布记录。'
  return source
}
export function readySources(rows: PaperRow[]) {
  if (!rows.length) throw Error('请勾选至少一条可用题录。')
  const keys = new Set<string>()
  const dois = new Set<string>()
  const records = rows.map((row) => {
    const record = usable(row)
    if (!record || record.doi !== row.doi) throw Error('选项中仍有待核 DOI，请先核对并采用，或取消勾选。')
    if (dois.has(row.doi)) throw Error('有重复的 DOI，请重新勾选。')
    const source = sourceOf(record)
    if (keys.has(source.key)) source.key += '-' + keys.size
    keys.add(source.key)
    dois.add(row.doi)
    return source
  })
  return { records }
}
export type Selection = ReturnType<typeof readySources>

export async function saveCopy(
  owner: string,
  name: string,
  style: CitationStyle,
  selection: Selection,
  active: () => boolean,
) {
  const { createWork, removeWork } = await import('../studio/library')
  assertOwner(owner)
  if (!active()) throw Error('操作已停止。')
  const work = await createWork(name, { kind: 'research', sources: selection.records, style }, owner, {
    duplicateOnConflict: true,
  })
  if (owner !== scope() || !active()) {
    await removeWork(work.id, owner)
    throw Error('工作区已切换，未保留新副本。')
  }
  return work.id
}
