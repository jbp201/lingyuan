export type ProtocolChoice = 'auto' | '2026-07-28' | '2025-11-25'
export type Setup = {
  id?: string
  rev?: string
  label: string
  url: string
  token: string
  forget?: boolean
  protocol: ProtocolChoice
}
export type ListedTool = { name: string; title?: string; description: string; problem?: string }
export type Catalog = { url: string; version: string; tools: ListedTool[]; ignored: number; ticket: string }
export type Service = Omit<Catalog, 'ticket'> & {
  id: string
  rev: string
  label: string
  hasToken: boolean
}
export type ManagerAPI = {
  desktop: boolean
  active?: { id: string; names: string[] }
  list: () => Promise<Service[]>
  discover: (input: Setup, signal: AbortSignal) => Promise<Catalog>
  save: (input: Setup, ticket: string) => Promise<Service>
  remove: (item: Service) => Promise<void>
  use?: (item: Service, names: string[]) => void
  clear?: () => void
}
