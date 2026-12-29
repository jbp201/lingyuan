import { dialog, session, shell, type BrowserWindow, type DownloadItem } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { copyFile, link, lstat, mkdtemp, realpath, rmdir, unlink } from 'node:fs/promises'
import { join, resolve, basename } from 'node:path'
import { unpackSignature } from '../src/catalog/signed'
import type {
  DownloadRequest,
  DownloadProgress,
  DownloadReceipt,
  DownloadStage,
} from '../src/platform/verified-download'

type Part = { name: string; type: 'apk' | 'exe' | 'zip'; bytes: number; sha256: string; local: boolean }
const base = 'https://tonkenbyg.com/lingyuan/downloads/'
const suffixes = { apk: 'Android.apk', exe: 'Windows-x64.exe', zip: 'Windows-x64.zip' }
const wrong = () => new Error('下载文件与签名清单不一致。请重新检查版本。')

// No URL, output path, command or digest supplied by a renderer is trusted.
// Resolve a fixed official mirror through a signed Lingyuan release record.
export async function signedPart(input: DownloadRequest): Promise<Part> {
  if (
    typeof input.signed !== 'string' ||
    typeof input.name !== 'string' ||
    typeof input.id !== 'string' ||
    !/^[0-9a-f-]{36}$/iu.test(input.id)
  )
    throw wrong()
  const manifest = await unpackSignature(input.signed)
  if (
    manifest.app !== 'lingyuan' ||
    !/^\d+\.\d+\.\d+(?:-(?:preview|rc|beta)\.\d+)?$/u.test(manifest.version) ||
    !Array.isArray(manifest.files)
  )
    throw wrong()
  const part: Part = manifest.files.find((f: Part) => f.name === input.name)
  if (
    !part ||
    part.local !== true ||
    !Object.hasOwn(suffixes, part.type) ||
    part.name !== 'Lingyuan-' + manifest.version + '-' + suffixes[part.type] ||
    !Number.isSafeInteger(part.bytes) ||
    part.bytes < 1 ||
    !/^[a-f0-9]{64}$/u.test(part.sha256)
  )
    throw wrong()
  return part
}

const status = (path: string) =>
  lstat(path).catch((e) => {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw e
  })
async function matches(file: string, part: Part, signal: AbortSignal) {
  signal.throwIfAborted()
  const meta = await status(file)
  if (!meta || !meta.isFile() || meta.isSymbolicLink() || meta.size !== part.bytes) return false
  const hash = createHash('sha256')
  let count = 0
  for await (const block of createReadStream(file, { signal })) {
    count += block.length
    hash.update(block)
  }
  return count === part.bytes && hash.digest('hex') === part.sha256
}

type Ticket = {
  url: string
  bytes: number
  accept: (item: DownloadItem) => void
  fail: () => void
}
let task: Ticket | undefined
let transferSession: Electron.Session | undefined
function lane() {
  if (transferSession) return transferSession
  const only = session.fromPartition('ly-verified-download', { cache: false })
  only.setPermissionRequestHandler((_contents, _permission, ack) => ack(false))
  only.webRequest.onBeforeRequest((request, next) => next({ cancel: !task || request.url !== task.url }))
  only.on('will-download', (event, item) => {
    const ticket = task
    if (!ticket || item.getURL() !== ticket.url) {
      event.preventDefault()
      return
    }
    if (
      item.getURLChain().some((u) => u !== ticket.url) ||
      (item.getTotalBytes() > 0 && item.getTotalBytes() !== ticket.bytes)
    ) {
      event.preventDefault()
      ticket.fail()
      return
    }
    ticket.accept(item)
  })
  transferSession = only
  return only
}

async function receive(target: string, part: Part, signal: AbortSignal, progress: (n: number) => void) {
  signal.throwIfAborted()
  if (task) throw Error('另一个下载尚未结束。')
  // Distinct request IDs keep a cancelled, late response out of any later session.
  const url = base + part.name + '?request=' + randomUUID()
  const isolated = lane()
  await new Promise<void>((resolve, reject) => {
    let item: DownloadItem | undefined,
      finished = false
    const timer = setTimeout(() => finish(Error('下载长时间没有进展，请重试。')), 70000)
    const cancel = () => finish(Error('已停止下载。'))
    function finish(error?: Error) {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', cancel)
      clearTimeout(timer)
      if (task?.url === url) task = undefined
      if (error) {
        reject(error)
        item?.cancel()
      } else resolve()
    }
    signal.addEventListener('abort', cancel, { once: true })
    task = {
      url,
      bytes: part.bytes,
      fail: () => finish(wrong()),
      accept(download) {
        item = download
        try {
          download.setSavePath(target)
          let last = 0
          download.on('updated', () => {
            if (finished) return
            const n = download.getReceivedBytes()
            if (n > part.bytes) {
              finish(wrong())
              return
            }
            if (n > last) {
              last = n
              timer.refresh()
              progress(n)
            }
          })
          download.once('done', (_, state) => {
            if (finished) return
            item = undefined
            if (state === 'completed' && download.getReceivedBytes() === part.bytes) finish()
            else if (state === 'cancelled') finish(Error('下载已取消。'))
            else finish(Error('下载中断，请重试或从发布页下载。'))
          })
        } catch {
          finish(Error('无法写入所选文件夹。'))
        }
      },
    }
    try {
      isolated.downloadURL(url)
    } catch {
      finish(Error('暂时无法开始下载。'))
    }
  })
}

export function downloads(win: BrowserWindow, notify: (state: DownloadProgress) => void) {
  let active: { id: string; controller: AbortController } | undefined
  let saved: { id: string; path: string } | undefined
  const stop = (id?: string) => {
    if (active && (!id || id === active.id)) active.controller.abort()
  }
  async function start(input: DownloadRequest): Promise<DownloadReceipt | null> {
    if (active) throw Error('请等待上一次下载结束。')
    const controller = new AbortController()
    active = { id: input.id, controller }
    saved = undefined
    const { signal } = controller
    let staging: string | undefined, temporary: string | undefined
    try {
      const part = await signedPart(input)
      const send = (stage: DownloadStage, received = 0) => {
        if (!signal.aborted) notify({ id: input.id, stage, received, bytes: part.bytes })
      }
      send('choose')
      const choice = await dialog.showOpenDialog(win, {
        title: '保存 ' + part.name + ' 到文件夹',
        buttonLabel: '选择文件夹',
        properties: ['openDirectory', 'createDirectory'],
      })
      signal.throwIfAborted()
      if (choice.canceled || !choice.filePaths.length) return null
      const folder = await realpath(resolve(choice.filePaths[0]))
      const path = join(folder, part.name)
      const result = (reused: boolean) => {
        saved = { id: input.id, path }
        return { id: input.id, file: basename(path), bytes: part.bytes, reused }
      }
      if (await status(path)) {
        send('check', part.bytes)
        if (await matches(path, part, signal)) return result(true)
        throw Error('所选位置有不同的同名文件，请换一个文件夹。')
      }
      signal.throwIfAborted()
      staging = await mkdtemp(join(folder, '.lingyuan-loading-'))
      temporary = join(staging, part.name)
      send('receive')
      await receive(temporary, part, signal, (n) => send('receive', n))
      send('check', part.bytes)
      if (!(await matches(temporary, part, signal))) throw wrong()
      signal.throwIfAborted()
      send('save', part.bytes)
      try {
        // Link on the same volume so no existing file can be overwritten.
        await link(temporary, path)
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        if (!['ENOTSUP', 'EINVAL', 'EPERM', 'EOPNOTSUPP', 'ENOSYS'].includes(code ?? '')) throw e
        await copyFile(temporary, path, constants.COPYFILE_EXCL)
      }
      return result(false)
    } catch (e) {
      if (signal.aborted) return null
      if (e instanceof Error && /^[\u4e00-\u9fa5]/u.test(e.message)) throw e
      throw Error('未能下载文件。请核对网络、磁盘空间和文件夹权限。')
    } finally {
      if (temporary) await unlink(temporary).catch(() => {})
      if (staging) await rmdir(staging).catch(() => {})
      active = undefined
    }
  }
  function reveal(id: string) {
    if (!saved || id !== saved.id) throw Error('请重新核对文件。')
    shell.showItemInFolder(saved.path)
  }
  return { start, stop, reveal }
}
