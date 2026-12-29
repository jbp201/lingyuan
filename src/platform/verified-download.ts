export type DownloadRequest = { id: string; signed: string; name: string }
export type DownloadStage = 'choose' | 'receive' | 'check' | 'save'
export type DownloadProgress = { id: string; stage: DownloadStage; received: number; bytes: number }
export type DownloadReceipt = { id: string; file: string; bytes: number; reused: boolean }
