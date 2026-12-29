import { studyStore } from '../studio/reading/archive'
import type { Study } from '../studio/reading/model'
import { encodeStudy } from '../studio/reading/portable'
import { audit, type Audit } from '../studio/reading/verify'
import { compose } from '../studio/reading/writing'
import type { Flag, Job, LocalItem, Mode, Reviewed } from './contracts'
import { check, digest, jsonBytes, numbered } from './shared'

const changed = '工作集、原件或题录有更新，请返回重新核对。'
type Report = NonNullable<Reviewed['reading']>

async function proofs(scope: string, study: Study, job: Job, step?: (label: string) => void) {
  check(job)
  const signal = job.signal ?? new AbortController().signal
  const proof = await audit(study, study.clips, scope, signal, step ?? (() => {}))
  check(job)
  return { proof, stamp: await digest(jsonBytes([...proof])) }
}

export async function reviewReading(
  scope: string,
  item: LocalItem,
  mode: Mode,
  job: Job,
  inspect: (text: string, where: string) => void,
  step?: (label: string) => void,
) {
  const { study, updated, revision } = await studyStore(scope).snapshot(item.originId)
  if (updated !== item.updated || study.title !== item.title) throw new Error(changed)
  check(job)
  const catalogs = new Set<string>()
  const connected = new Set(study.files.filter((file) => !file.missing).map((file) => file.id))
  const detached = new Set([
    ...study.files.filter((file) => file.missing).map((file) => file.id),
    ...study.clips.filter((c) => !connected.has(c.file)).map((c) => c.file),
  ])
  for (const file of study.files) {
    if (file.record?.library) catalogs.add(file.record.library)
    if (file.suggestion?.library) catalogs.add(file.suggestion.library)
    inspect(file.title, 'PDF 文件名')
  }
  const reading: Report = {
    revision,
    catalogues: [...catalogs],
    notes: study.clips.length,
    cited: 0,
    local: 0,
    pending: 0,
    personal: 0,
    privateFields: 0,
    detached: detached.size,
  }
  for (const [i, topic] of study.topics.entries()) {
    inspect(topic.title, `主题 ${i + 1} 名称`)
    if (topic.thought.trim()) {
      reading.privateFields++
      inspect(topic.thought, `主题 ${i + 1} 的个人归纳`)
    }
  }
  const flags: Flag[] = []
  const raw = jsonBytes(study).byteLength
  if (mode === 'delivery') {
    if (!reading.notes && !reading.privateFields)
      throw new Error('暂无研读笔记或主题归纳。若要备份工作集，请切换到设备迁移。')
    const { proof, stamp } = await proofs(scope, study, job, step)
    reading.proof = stamp
    for (const [i, clip] of study.clips.entries()) {
      const result = proof.get(clip.id)
      if (result?.cite) reading.cited++
      else if (result?.verified) reading.local++
      else if (clip.quote || clip.unplaced) reading.pending++
      else reading.personal++
      if (clip.note.trim()) {
        reading.privateFields++
        inspect(clip.note, `第 ${i + 1} 条个人观点`)
      }
      if (result?.verified && clip.quote) inspect(clip.quote.text, `第 ${i + 1} 条摘录`)
      inspect(clip.printed, `第 ${i + 1} 条印刷页码`)
    }
    flags.push({
      issue: 'title',
      text: '工作集名、主题名、来源文件名和引用键可能包含身份信息。',
      removable: true,
    })
    if (reading.privateFields)
      flags.push({ issue: 'private', text: '工作集含个人观点或主题归纳，默认不交付。', removable: true })
    flags.push({
      issue: 'citation',
      text: '核对原文、印刷页码、正式著录及自引。题录作者和原句内容会保留。',
    })
  }
  return {
    reading,
    linked: [...connected],
    estimate: mode === 'migration' ? raw + 512 : 32000 + Math.ceil(raw * 1.5) + reading.notes * 330,
    flags,
  }
}

async function current(scope: string, row: Reviewed, job: Job) {
  check(job)
  const { study, updated, revision } = await studyStore(scope).snapshot(row.originId)
  check(job)
  if (
    !row.reading ||
    updated !== row.updated ||
    revision !== row.reading.revision ||
    study.title !== row.title
  )
    throw new Error(changed)
  return study
}
export async function migrationReading(
  scope: string,
  row: Reviewed,
  pdfs: Set<string>,
  catalogues: Set<string>,
  job: Job,
) {
  return encodeStudy(await current(scope, row, job), pdfs, catalogues)
}

async function verified(scope: string, row: Reviewed, job: Job) {
  const study = await current(scope, row, job)
  const { proof, stamp } = await proofs(scope, study, job)
  if (stamp !== row.reading?.proof) throw new Error(changed)
  return { study, proof }
}

/** Never use personal opinions, unresolved snapshots or an unchecked quotation as evidence. */
export async function deliverReading(
  scope: string,
  row: Reviewed,
  title: string,
  reduce: boolean,
  personal: boolean,
  job: Job,
  add: (extension: string, bytes: Uint8Array) => Promise<void>,
) {
  const { study, proof } = await verified(scope, row, job)
  let original = study,
    status: Audit = proof
  if (reduce) {
    const files = study.files.map((file, i) => ({
      ...file,
      record: file.record && {
        ...file.record,
        source: { ...file.record.source, key: 'ref' + numbered(i) },
      },
    }))
    original = {
      ...study,
      title,
      files,
      topics: study.topics.map((topic, i) => ({ ...topic, title: '主题 ' + numbered(i) })),
    }
    const names = new Map<string, string>()
    status = new Map()
    for (const clip of study.clips) {
      if (!names.has(clip.file)) names.set(clip.file, '材料 ' + numbered(names.size))
      status.set(clip.id, { ...proof.get(clip.id)!, title: names.get(clip.file)! })
    }
  }
  const data = compose(original, study.clips, status, {
    quotes: true,
    personal: personal && !reduce,
    style: study.style,
  })
  if (data.cited !== row.reading?.cited || data.verified !== row.reading.cited + row.reading.local)
    throw new Error(changed)
  check(job)
  await add('docx', await (await import('../studio/reading/word')).writeNotes(data, true))
  check(job)
  await add('xlsx', await (await import('../studio/reading/excel')).writeTable(data, true))
}

export async function recheckReading(scope: string, row: Reviewed, mode: Mode, job: Job) {
  if (mode === 'delivery') await verified(scope, row, job)
  else await current(scope, row, job)
}
