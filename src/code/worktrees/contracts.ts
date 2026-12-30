/** IDs refer to already-authorized desktop folders. No absolute paths or
 * caller-supplied Git revisions cross this boundary. */
export type WorktreeIntent = { branch: string; base: string }
export type WorktreePlan = WorktreeIntent & {
  id: string
  lease: string
  expires: number
  start: string
  source: string
  destination: string
  files: number
  bytes: number
  localChanges: boolean
}
export type WorktreeReceipt = {
  folderId: string
  branch: string
  start: string
}
export type WorktreeRow = {
  id: string
  name: string
  branch: string
  base: string
  start: string
  created: number
  status: 'ready' | 'permission' | 'changed'
}
export type WorktreeList = {
  primary: { id: string; name: string }
  entries: WorktreeRow[]
}
