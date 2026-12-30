import type { QuoteRequest, QuoteTarget } from '../../src/code/terminal/contracts'

export const panelRequest = 'ly-console-panel'
export const panelBounds = 'ly-console-bounds'
export const panelState = 'ly-console-state'
export const terminalStream = 'ly-console-display'
export const terminalAction = 'ly-console-action'
export const panelQuote = 'ly-console-approved-excerpt'
export const panelTarget = 'ly-console-excerpt-target'
export type Delivery = QuoteRequest & { lease: string }
export const isTarget = (value: unknown): value is QuoteTarget =>
  value === 'draft' || value === 'draft-local' || value === 'current' || value === 'current-local'
export const isTicket = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)
export const tabLimit = 4

export type Action =
  | { kind: 'ready' | 'hide' | 'new' }
  | { kind: 'select' | 'close' | 'interrupt'; id: string }
  | { kind: 'ack'; id: string; bytes: number }
  | { kind: 'input'; id: string; text: string }
  | { kind: 'quote-open' | 'quote-cancel'; id: string; ticket: string }
  | { kind: 'quote-confirm'; id: string; ticket: string; text: string }
  | { kind: 'fit'; id: string; columns: number; rows: number }

export type Screen =
  | { kind: 'quote-target'; id: string; ticket: string; project: string; target: QuoteTarget }
  | { kind: 'quote-drop'; ticket: string }
  | { kind: 'visible'; dark: boolean; focus: boolean; build: number }
  | { kind: 'add'; id: string; number: number }
  | { kind: 'selected' | 'closed' | 'ready'; id: string }
  | { kind: 'exit'; id: string; code?: number; reason?: string }
  | { kind: 'data'; id: string; chunk: Uint8Array }
  | { kind: 'notice'; message: string }
