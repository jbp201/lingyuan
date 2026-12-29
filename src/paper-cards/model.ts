import type { Source } from '../studio/model'

/** All persisted fields come from public index records. Neither the search
 * query nor nearby conversation text belongs in a bibliographic export. */
export type Publication = Pick<
  Source,
  | 'type'
  | 'title'
  | 'authors'
  | 'publication'
  | 'year'
  | 'publisher'
  | 'place'
  | 'volume'
  | 'issue'
  | 'pages'
  | 'flag'
> & { doi: string }

export type IndexRow = { doi: string; record?: Publication; limited?: true }
export interface PaperBatch {
  source: 'crossref-search-v1'
  runId: string
  callId: string
  round: number
  at: number
  rows: IndexRow[]
  titleOnly?: string[]
}
export interface AcceptedPaper {
  source: 'crossref-doi-v1'
  runId: string
  at: number
  record: Publication
}
export interface Mention {
  doi: string
  context: string
  title?: string
  authors?: string
  publication?: string
  year?: string
  count: number
}
export interface PaperRow {
  doi: string
  hits: { round: number; at: number; row: IndexRow }[]
  mention?: Mention
  accepted?: AcceptedPaper
}

export const maxBatchRows = 8
export const maxLookups = 20
export const maxMentions = 120
export const maxRecordSize = 10500
export const maxMessageSize = 196608
