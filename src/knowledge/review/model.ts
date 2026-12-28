import type { Note } from '../../core/types'
import type { StudioKind, StudioLocator, StudioProps } from '../../studio/contract'
import type { CitationStyle, Source } from '../../studio/model'
import type { KnowledgeHit, KnowledgeSource } from '../contract'
import { findDoi } from '../../studio/research/citations'

export const fields = {
  question: '研究问题',
  population: '对象与样本',
  method: '研究方法',
  finding: '主要结果',
  limitation: '局限与边界',
}
export const decisions = { pending: '待筛选', include: '纳入', later: '待补资料', exclude: '排除' }
export type Field = keyof typeof fields
export type Decision = keyof typeof decisions
export const fieldOrder = Object.keys(fields) as Field[]
export const statuses = Object.keys(decisions) as Decision[]
export type Origin = { workId: string; key: string; kind: 'research' | 'document'; title: string }
export type Candidate = {
  source?: Source
  origin?: Origin
  material?: KnowledgeSource
  label: string
}
export interface Support {
  id: string
  field: Field
  /** The extraction field as reviewed. A later edit invalidates the previous confirmation. */
  claim: string
  quote: string
  location: string
  title: string
  type: 'pdf' | 'ocr' | 'hit' | 'abstract'
  page?: number
  pdf?: string
  hit?: KnowledgeHit
  printedPage?: string
  documentStamp?: string
  checked?: number
}
export interface Study extends Candidate {
  id: string
  citation: string
  status: Decision
  reason: string
  metadataChecked?: number
  theme: string
  studyGroup?: string
  values: Record<Field, string>
  evidence: Support[]
  updated: number
}
export interface Review {
  id: string
  title: string
  question: string
  criteria: string
  style: CitationStyle
  rows: Study[]
  created: number
  revision: number
}
export interface ReviewSummary {
  id: string
  title: string
  question: string
  count: number
  included: number
  revision: number
}
export interface WorkspaceProps {
  scope: string
  notes?: readonly Note[]
  seed?: { workId: string; title: string; items: Source[]; style: CitationStyle }
  picks?: KnowledgeHit[]
  close: () => void
  saveFile?: StudioProps['saveFile']
  open: (kind: StudioKind, id: string, locator?: StudioLocator) => void
  openNote?: (id: string) => void
  openUrl?: (url: string) => void
}
export const maxStudies = 350
export const maxEvidence = 1600

export function candidate(
  source: Source,
  workId?: string,
  title?: string,
  kind: Origin['kind'] = 'research',
): Candidate {
  const { notes: _private, ...record } = source
  return {
    source: record,
    origin: workId ? { workId, key: source.key, kind, title: title || '' } : undefined,
    label: source.title || source.doi || source.key,
  }
}
export const material = (record: KnowledgeSource): Candidate => ({ material: record, label: record.title })
const plain = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, '')
export function sameRecord(a: Source, b: Source) {
  const left = findDoi(a.doi || '').toLowerCase(),
    right = findDoi(b.doi || '').toLowerCase()
  if (left && right) return left === right
  return !!(
    a.title &&
    b.title &&
    a.year &&
    a.year === b.year &&
    plain(a.title) === plain(b.title) &&
    a.authors[0] &&
    b.authors[0] &&
    plain(a.authors[0]) === plain(b.authors[0])
  )
}
export function sameItem(row: Study, item: Candidate) {
  if (row.source && item.source)
    return (
      sameRecord(row.source, item.source) ||
      !!(row.origin && row.origin.workId === item.origin?.workId && row.origin.key === item.origin.key)
    )
  return !!(row.material && row.material.id === item.material?.id)
}
export const now = () => Date.now()
export const uuid = () => crypto.randomUUID()
export function makeReview(title: string, question: string, style: CitationStyle = 'gb'): Review {
  return {
    id: uuid(),
    title: title.trim() || '未命名综述',
    question: question.trim(),
    criteria: '',
    style,
    rows: [],
    revision: 0,
    created: now(),
  }
}
export function addStudies(review: Review, items: Candidate[]) {
  const rows = review.rows.slice()
  const keys = new Set(rows.map((i) => i.citation))
  const newRows: string[] = []
  for (const item of items) {
    if (rows.some((row) => sameItem(row, item))) continue
    if (rows.length === maxStudies)
      throw new Error('单份综述最多 ' + maxStudies + ' 行，请按研究问题拆分。')
    const stem =
      item.source?.key.replace(/[^\w:.-]+/g, '-').replace(/^-+|-+$/g, '') || 'source-' + (rows.length + 1)
    let citation = stem
    for (let i = 2; keys.has(citation); i++) citation = stem + '-' + i
    keys.add(citation)
    const id = uuid()
    rows.push({
      ...item,
      id,
      citation,
      status: 'pending',
      reason: '',
      theme: '',
      values: { question: '', population: '', method: '', finding: '', limitation: '' },
      evidence: [],
      updated: now(),
    })
    newRows.push(id)
  }
  return { next: { ...review, rows }, newRows, skipped: items.length - newRows.length }
}
export function decisionCount(review: Review, status: Decision) {
  return review.rows.filter((r) => r.status === status).length
}
export function changeRow(review: Review, id: string, patch: Partial<Study>): Review {
  const rows = review.rows.map((row) => (row.id === id ? { ...row, ...patch, updated: now() } : row))
  if (rows.reduce((sum, row) => sum + row.evidence.length, 0) > maxEvidence)
    throw new Error('单份综述最多 ' + maxEvidence + ' 条摘录。')
  return { ...review, rows }
}
export function studyRef(row: Study) {
  const item = row.source
  return item
    ? [
        item.authors.slice(0, 3).join('、') + (item.authors.length > 3 ? ' 等' : ''),
        item.year,
        item.publication || item.publisher,
      ]
        .filter(Boolean)
        .join(' · ')
    : row.material?.kind === 'note'
      ? '本机笔记'
      : '本机资料'
}
export const extractionCount = (row: Study) => fieldOrder.filter((field) => row.values[field].trim()).length
export const haveClaim = (row: Study, item: Support) =>
  !!item.claim && item.claim === row.values[item.field].trim()
