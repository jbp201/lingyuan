import type {
  ChangePlan,
  FileChange,
  FileHit,
  FileSnapshot,
  FindOptions,
  FindResult,
  ProjectFile,
} from './contracts'

export const FILE_BYTES = 2 * 1024 * 1024
export const MAX_FILES = 5000
export const BATCH_BYTES = 6 * 1024 * 1024
export const MAX_EDITS = 30

const privateNames =
  /^(?:\.git|\.hg|\.svn|\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.npmrc|\.netrc|\.pypirc|\.docker|\.config|\.env(?:\..*)?|\.git-credentials|\.yarnrc(?:\.yml)?|\.lingyuan-.*|\.ly-write-.*|credentials?(?:\..*)?|secrets?(?:\..*)?|id_(?:rsa|dsa|ecdsa|ed25519).*|auth\.json|service[-_]?account.*\.json|local\.properties|keystore\.properties)$/i
const ignored =
  /^(?:node_modules|\.venv|venv|__pycache__|\.cache|\.gradle|\.next|\.turbo|\.idea|\.DS_Store|\.parcel-cache|dist|build|coverage|target)$/i
const binary =
  /\.(?:jpe?g|png|webp|gif|ico|bmp|avif|mp[34]|wav|ogg|mov|wmv|pdf|docx?|pptx?|xlsx?|eot|woff2?|[to]tf|zip|rar|tar|gz|bz2|7z|xz|apk|aab|ipa|exe|dylib|dll|so|a|o|class|jar|wasm|bin|db|sqlite3?|lockb|pyc|pyd|pem|key|pfx|p12|crt|jks|keystore|der|kdbx)$/i
const reserved = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu

/** A Git checkout may contain ordinary assets that the text editor skips.
 * Keep private file names, device aliases and key containers out. */
export function protectedGitName(segment: string): boolean {
  return (
    privateNames.test(segment) ||
    reserved.test(segment) ||
    /\.(?:pem|key|pfx|p12|crt|jks|keystore|der|kdbx)$/i.test(segment)
  )
}
export function safeSegment(segment: string): boolean {
  return (
    !!segment &&
    segment.length <= 240 &&
    !/[ .]$|[\p{Cc}:*?<>|"\\/]/u.test(segment) &&
    !reserved.test(segment) &&
    !privateNames.test(segment) &&
    !ignored.test(segment) &&
    !binary.test(segment)
  )
}
export function relativeName(value: string): string {
  if (typeof value !== 'string' || !value || value.length > 600 || /^[\\/]/.test(value)) {
    throw new Error('请选择项目内的相对文件路径。')
  }
  const parts = value.replaceAll('\\', '/').split('/')
  if (parts.length > 32 || !parts.every(safeSegment)) {
    throw new Error('路径包含无效名称、依赖目录、私密文件或二进制文件。')
  }
  return parts.join('/')
}
export function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

export const utf8 = new TextEncoder()

export function validateText(text: string): number {
  if (typeof text !== 'string' || text.includes('\0')) throw new Error('只支持 UTF-8 文本文件。')
  const size = utf8.encode(text).length
  if (size > FILE_BYTES) throw new Error('单个文本文件不能超过 2 MiB。')
  return size
}
export function normalized(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}
export function sourceBytes(text: string, base?: Pick<FileSnapshot, 'eol' | 'bom'> | null): Uint8Array {
  const lines = normalized(text)
  const encoded = utf8.encode(
    (base?.bom ? '\uFEFF' : '') + (base?.eol === 'crlf' ? lines.replaceAll('\n', '\r\n') : lines),
  )
  if (encoded.length > FILE_BYTES) throw new Error('保存后的文本文件超过 2 MiB。')
  return encoded
}
export function decodeFile(bytes: Uint8Array): Pick<FileSnapshot, 'text' | 'eol' | 'bom'> {
  if (bytes.length > FILE_BYTES) throw new Error('单个文本文件不能超过 2 MiB。')
  let value: string
  try {
    value = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('无法作为 UTF-8 文本读取，请先转换文件编码。')
  }
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  if (value.includes('\0')) throw new Error('二进制文件无法在代码编辑器中打开。')
  return { text: normalized(value), eol: value.includes('\r\n') ? 'crlf' : 'lf', bom }
}

export function conflict(path: string): Error {
  return new Error(path + ' 自上次读取后已被修改。请重新打开文件并核对差异。')
}

export async function preparePlan(
  details: Pick<ChangePlan, 'id' | 'lease' | 'title' | 'runId'>,
  input: FileChange[],
  read: (path: string) => Promise<FileSnapshot | null>,
): Promise<ChangePlan> {
  if (!Array.isArray(input) || !input.length || input.length > MAX_EDITS)
    throw new Error('每次可审阅 1 到 30 个文件。')
  const files: ChangePlan['files'] = []
  const paths = new Set<string>()
  let size = 0
  for (const item of input) {
    const path = relativeName(item.path)
    const key = path.toLowerCase()
    if (paths.has(key)) throw new Error('一个提交中不能重复编辑同一路径。')
    paths.add(key)
    size += validateText(item.text)
    const before = await read(path)
    if ((before?.version ?? null) !== item.previous) throw conflict(path)
    size += before?.size ?? 0
    if (size > BATCH_BYTES) throw new Error('变更前后的内容总量超过 6 MiB，请分批操作。')
    const text = normalized(item.text)
    if (before?.text === text) continue
    files.push({ path, before: before?.text ?? null, previous: item.previous, text })
  }
  if (!files.length) throw new Error('没有需要写入的变更。')
  return { ...details, files }
}

export function selectChanges(plan: ChangePlan | undefined, paths?: string[]) {
  if (!plan) throw new Error('审阅已失效，请重新生成变更。')
  if (!paths) return plan.files
  const chosen = new Set(paths)
  const selected = plan.files.filter((file) => chosen.has(file.path))
  if (!selected.length || selected.length !== chosen.size) throw new Error('请从当前变更中选择文件。')
  return selected
}

export async function findFiles(
  list: ProjectFile[],
  options: FindOptions,
  read: (path: string) => Promise<Pick<FileSnapshot, 'text'> | null>,
): Promise<FindResult> {
  const query = options.query.trim()
  if (!query || query.length > 512 || query.includes('\n'))
    throw new Error('请输入单行搜索词，最多 512 个字符。')
  const scope = options.path ? relativeName(options.path.replace(/[\\/]+$/, '')) : ''
  const limit = Math.min(250, Math.max(1, Math.trunc(options.limit || 80)))
  const match = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), options.matchCase ? 'g' : 'gi')
  const hits: FileHit[] = []
  let scanned = 0
  let used = 0
  for (const file of list) {
    if (scope && file.path !== scope && !file.path.startsWith(scope + '/')) continue
    if (file.size > FILE_BYTES) continue
    used += file.size
    if (used > 16 * 1024 * 1024 || scanned >= 1500) return { hits, scanned, truncated: true }
    const snapshot = await read(file.path).catch(() => null)
    if (!snapshot) continue
    scanned++
    const lines = snapshot.text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      match.lastIndex = 0
      for (let found = match.exec(lines[i]); found; found = match.exec(lines[i])) {
        if (hits.length >= limit) return { hits, scanned, truncated: true }
        const at = found.index
        const start = Math.max(0, at - 36)
        const snippet = (start ? '…' : '') + lines[i].slice(start, at + query.length + 90)
        hits.push({
          path: file.path,
          line: i + 1,
          column: at + 1,
          snippet,
          offset: at - start + (start ? 1 : 0),
          length: found[0].length,
        })
      }
    }
  }
  return { hits, scanned, truncated: false }
}
