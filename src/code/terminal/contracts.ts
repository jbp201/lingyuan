/** The main renderer positions a private native view and can receive a
 * manually reviewed excerpt. No terminal stream or input function is exposed. */
export type DockBounds = { x: number; y: number; width: number; height: number; dark: boolean }
export type DockState = { lease: string; tabs: number; running: number; collapsed?: boolean }
/** The console receives only the destination category, never any chat text. */
export type QuoteTarget = 'draft' | 'draft-local' | 'current' | 'current-local'
export type QuoteRequest =
  | { kind: 'prepare'; ticket: string; expires: number }
  | { kind: 'drop'; ticket: string }
  | { kind: 'append'; ticket: string; expires: number; text: string }
export type QuoteReceiver = (request: QuoteRequest) => Promise<QuoteTarget | undefined>
export interface TerminalDock {
  status: (lease: string) => Promise<DockState>
  open: (lease: string) => Promise<boolean>
  place: (lease: string, bounds: DockBounds | null) => void
  listen: (update: (state: DockState) => void) => () => void
  onQuote?: (lease: string, receiver: QuoteReceiver) => () => void
}
