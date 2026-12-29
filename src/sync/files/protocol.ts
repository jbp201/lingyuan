import { validId } from '../../shared/lan'

// Only an offer is public. Names, paths, file contents and the local revision
// check never ride a conversation snapshot. A ticket is scoped to one link.
export type FileOffer = {
  id: string
  ticket: string
  kind: 'web' | 'files'
  count: number
  size: number
  until: number
}
export type FileClaim = { thread: string; entry: string; offer: FileOffer }
export type FileAudience = { target: string; thread: string; created: number }
export type FileGrant = FileClaim & FileAudience & { revision: string }
export type FileUpload = {
  at: number
  parts: string[]
  sent: number
  proof: string
}
export type FileRequest = { type: 'request-files' } & FileClaim
export type FileSendControl = {
  request: string
  ticket: string
  upload: FileUpload
  check: () => void
  checkpoint: (sent: number) => Promise<void>
}

export const OFFER_MS = 7 * 86400000
export const REQUEST_MS = 30 * 60000
export const CHUNK = 345600
// At most 500 KB of text, 30 pairs of UTF-8 path records and ZIP headers.
export const ZIP_LIMIT = 650000
export const MAX_OFFERS = 8
export const validProof = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
export const expires = (at: number, offer: FileOffer) => Math.min(at + REQUEST_MS, offer.until)
export const fileLabel = (offer: FileOffer) => (offer.kind === 'web' ? '网页副本' : '源文件副本')
export const archiveName = (offer: FileOffer) => fileLabel(offer) + '-' + offer.ticket.slice(0, 8) + '.zip'

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k))
}
export function isOffer(value: unknown): value is FileOffer {
  if (!exact(value, ['id', 'ticket', 'kind', 'count', 'size', 'until'])) return false
  const { id, ticket, kind, count, size, until } = value
  return (
    validId(id) &&
    validId(ticket) &&
    id !== ticket &&
    (kind === 'web' || kind === 'files') &&
    typeof count === 'number' &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    count <= 30 &&
    typeof size === 'number' &&
    Number.isSafeInteger(size) &&
    size > 0 &&
    size <= 500000 &&
    typeof until === 'number' &&
    Number.isSafeInteger(until) &&
    until > 0
  )
}
export function readOffers(values: unknown) {
  if (!Array.isArray(values) || values.length > MAX_OFFERS) return
  const result: FileOffer[] = []
  for (const offer of values) {
    if (!isOffer(offer) || result.some((o) => o.id === offer.id || o.ticket === offer.ticket)) return
    result.push(offer)
  }
  return result.length ? result : undefined
}
export function isClaim(value: unknown, request = false): value is FileClaim {
  const fields = ['thread', 'entry', 'offer']
  if (request) fields.push('type')
  return (
    exact(value, fields) &&
    (!request || value.type === 'request-files') &&
    validId(value.thread) &&
    validId(value.entry) &&
    isOffer(value.offer)
  )
}
export const sameOffer = (a: FileOffer, b: FileOffer) =>
  a.id === b.id &&
  a.ticket === b.ticket &&
  a.kind === b.kind &&
  a.count === b.count &&
  a.size === b.size &&
  a.until === b.until
export const sameClaim = (a: FileClaim, b: FileClaim) =>
  a.entry === b.entry && a.thread === b.thread && sameOffer(a.offer, b.offer)
export const claimOf = ({ thread, entry, offer }: FileClaim): FileClaim => ({ thread, entry, offer })
