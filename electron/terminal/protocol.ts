export const panelRequest = 'ly-console-panel'
export const panelBounds = 'ly-console-bounds'
export const panelState = 'ly-console-state'
export const terminalStream = 'ly-console-display'
export const terminalAction = 'ly-console-action'
export const tabLimit = 4

export type Action =
  | { kind: 'ready' | 'hide' | 'new' }
  | { kind: 'select' | 'close' | 'interrupt'; id: string }
  | { kind: 'ack'; id: string; bytes: number }
  | { kind: 'input'; id: string; text: string }
  | { kind: 'fit'; id: string; columns: number; rows: number }

export type Screen =
  | { kind: 'visible'; dark: boolean; focus: boolean; build: number }
  | { kind: 'add'; id: string; number: number }
  | { kind: 'selected' | 'closed' | 'ready'; id: string }
  | { kind: 'exit'; id: string; code?: number; reason?: string }
  | { kind: 'data'; id: string; chunk: Uint8Array }
  | { kind: 'notice'; message: string }
