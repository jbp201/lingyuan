import {
  Capacitor,
  registerPlugin,
  SystemBars,
  SystemBarsStyle,
  type PluginListenerHandle,
} from '@capacitor/core'
import { watchAndroidWindow, type AndroidWindowState } from './android-window'
import type {
  NativeReply,
  NativeRequest,
  NearbyHost,
  NoticeTarget,
  PlatformBridge,
  RelaySession,
  RelayDuration,
  RelaySource,
  RelayAcknowledgement,
  SharedFile,
  SharePayload,
  TextLayout,
} from './contracts'

type Transfer = { id: string }
type NoticePermission = 'granted' | 'prompt' | 'denied'
type NoticeKind =
  'review' | 'request' | 'finished' | 'ended' | 'pair' | 'inbox' | 'budget' | 'update' | 'planner'
type Shortcut = 'compose' | 'photo' | 'scan' | 'link' | 'tasks' | 'note'
type SharedSource = Transfer & { name: string; size: number; mime?: string }
type EventData = {
  text?: string
  file?: SharedSource
  files?: SharedSource[]
  issue?: string
  selection?: boolean
  target?: string
}
type FileChunk = Transfer & { base64: string }
type NetworkHeader = Omit<NativeReply, 'body'>
type Native = {
  quickTarget(options: { id?: string }): Promise<{ status: 'enabled' | 'off' | 'unsupported' | 'limited' }>
  requestWidgetPin(): Promise<{ status: 'requested' | 'unsupported' }>
  relaySession(options: {
    minutes: RelayDuration
    sources?: RelaySource[]
    allChannelsWatched?: boolean
  }): Promise<RelaySession>
  relayAck(options: RelayAcknowledgement): Promise<void>
  relayStatus(): Promise<RelaySession>
  readSecret(options: { key: string }): Promise<{ value?: string }>
  writeSecret(options: { key: string; value: string | null }): Promise<void>
  openRequest(options: NativeRequest & Transfer & { staged?: boolean }): Promise<NetworkHeader>
  stageBody(options: Transfer & { text: string }): Promise<void>
  nextChunk(options: Transfer): Promise<{ text?: string; done: boolean }>
  abort(options: Transfer): Promise<void>
  login(): Promise<{ refresh: string }>
  scanPairing(): Promise<{ value: string }>
  capturePage(): Promise<SharedSource>
  dictate(): Promise<{ value: string }>
  recognizeText(options: Transfer): Promise<{ text: string }>
  recognizeLayout(options: Transfer): Promise<TextLayout>
  findHosts(): Promise<{ hosts: NearbyHost[] }>
  deviceName(): Promise<{ value: string }>
  installedBuild(): Promise<{ version: string; code: number }>
  openUrl(options: { url: string }): Promise<void>
  beginFile(options: Transfer & { name: string; mime: string; size: number; mode: FileMode }): Promise<void>
  appendFile(options: FileChunk): Promise<void>
  finishFile(options: Transfer): Promise<void>
  discardFile(options: Transfer): Promise<void>
  readShare(options: Transfer & { offset: number }): Promise<{ base64: string }>
  releaseShare(options: Transfer): Promise<void>
  notify(options: { kind: NoticeKind; target?: NoticeTarget }): Promise<void>
  notificationPermission(): Promise<{ state: NoticePermission }>
  requestNotificationPermission(): Promise<{ granted: boolean }>
  openNotificationSettings(): Promise<void>
  background(): Promise<void>
  surface(options: { dark: boolean }): Promise<void>
  addListener(name: 'shared', callback: (data: EventData) => void): Promise<PluginListenerHandle>
  addListener(name: 'back', callback: () => void): Promise<PluginListenerHandle>
  addListener(name: 'resume', callback: () => void): Promise<PluginListenerHandle>
  addListener(name: 'relayTick', callback: (state: RelaySession) => void): Promise<PluginListenerHandle>
  addListener(
    name: 'windowState',
    callback: (state: AndroidWindowState) => void,
  ): Promise<PluginListenerHandle>
  addListener(name: 'notice', callback: (target: NoticeTarget) => void): Promise<PluginListenerHandle>
  addListener(
    name: 'shortcut',
    callback: (data: { action: Shortcut }) => void,
  ): Promise<PluginListenerHandle>
}

const bridge = registerPlugin<Native>('Lingyuan')

// WebView 140+ draws behind the bars. Older versions use native padding, so both
// the icon style and the window behind that padding must follow the chosen theme.
if (Capacitor.getPlatform() === 'android' && typeof document !== 'undefined') {
  watchAndroidWindow((update) => bridge.addListener('windowState', update))
  const sync = () => {
    const dark = document.documentElement.dataset.theme === 'dark'
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light })
      .then(() => bridge.surface({ dark }))
      .catch(() => {})
  }
  new MutationObserver(sync).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  sync()
}
type FileMode = 'share' | 'save' | 'recognize'
const block = 96 * 1024
const cancelled = () => new DOMException('已取消请求。', 'AbortError')

function check(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason ?? cancelled()
}

// Use pull-based reads. Slow consumers never accumulate an unbounded queue of SSE events.
// Exiting a for-await loop early also closes the native HTTP response.
async function transport(request: NativeRequest, signal: AbortSignal): Promise<NativeReply> {
  check(signal)
  const id = crypto.randomUUID()
  const abort = () => {
    void bridge.abort({ id }).catch(() => {})
  }
  signal.addEventListener('abort', abort, { once: true })
  let reading = false
  try {
    const { body, ...head } = request
    const staged = Boolean(body && body.length > block)
    if (staged && body) {
      let offset = 0
      while (offset < body.length) {
        check(signal)
        let end = Math.min(body.length, offset + block)
        const last = body.charCodeAt(end - 1)
        if (last >= 0xd800 && last <= 0xdbff && end < body.length) end--
        await bridge.stageBody({ id, text: body.slice(offset, end) })
        offset = end
      }
    }
    check(signal)
    const reply = await bridge.openRequest({ ...head, id, body: staged ? undefined : body, staged })
    check(signal)
    async function* chunks() {
      let complete = false
      try {
        while (!complete) {
          check(signal)
          const next = await bridge.nextChunk({ id })
          check(signal)
          complete = next.done
          if (next.text) yield next.text
        }
      } catch (error) {
        check(signal)
        throw error
      } finally {
        signal.removeEventListener('abort', abort)
        if (!complete) abort()
      }
    }
    reading = true
    if (request.stream) return { ...reply, body: chunks() }
    const parts: string[] = []
    let length = 0
    for await (const chunk of chunks()) {
      length += chunk.length
      if (length > 48 * 1024 * 1024) throw new Error('响应内容过大，请缩小范围后重试。')
      parts.push(chunk)
    }
    return { ...reply, body: parts.join('') }
  } catch (error) {
    check(signal)
    throw error
  } finally {
    if (!reading) {
      signal.removeEventListener('abort', abort)
      abort()
    }
  }
}

function base64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

async function stageFile<T>(
  name: string,
  mime: string,
  bytes: Uint8Array,
  mode: FileMode,
  finish: (id: string) => Promise<T>,
): Promise<T> {
  const id = crypto.randomUUID()
  await bridge.beginFile({ id, name, mime, size: bytes.byteLength, mode })
  try {
    for (let offset = 0; offset < bytes.length; offset += block) {
      await bridge.appendFile({ id, base64: base64(bytes.subarray(offset, offset + block)) })
    }
    return await finish(id)
  } catch (error) {
    await bridge.discardFile({ id }).catch(() => {})
    throw error
  }
}

async function receiveFile(file: SharedSource): Promise<Uint8Array> {
  const { id, size } = file
  try {
    const bytes = new Uint8Array(size)
    let offset = 0
    while (offset < size) {
      const chunk = atob((await bridge.readShare({ id, offset })).base64)
      if (!chunk || chunk.length > size - offset) throw new Error('分享的文件未完整读取。')
      for (let i = 0; i < chunk.length; i++) bytes[offset++] = chunk.charCodeAt(i)
    }
    return bytes
  } finally {
    await bridge.releaseShare({ id }).catch(() => {})
  }
}

async function receiveBatch(data: EventData, active: () => boolean): Promise<SharePayload | undefined> {
  const sources = data.files ?? (data.file ? [data.file] : [])
  const files: SharedFile[] = []
  let unread = 0
  let index = 0
  try {
    while (index < sources.length && active()) {
      const source = sources[index++]
      try {
        const bytes = await receiveFile(source)
        files.push({ name: source.name, mime: source.mime, bytes })
      } catch {
        unread++
      }
    }
    if (!active()) return
    const issue =
      [data.issue, unread ? unread + ' 份文件未能读完，请从原应用重新分享。' : '']
        .filter(Boolean)
        .join(' ') || undefined
    const target = data.target
    if (files.length > 1) return { text: data.text, files, issue, target }
    if (files.length) return { text: data.text, file: files[0], issue, target }
    if (data.text || issue) return { text: data.text, issue, selection: data.selection === true, target }
  } finally {
    // A cancelled listener or a failed read must release the rest of the native batch too.
    for (const item of sources.slice(index)) await bridge.releaseShare({ id: item.id }).catch(() => {})
  }
}

// The native bridge receives a category, never the notification body, financial figures or a chat title.
function noticeKind(title: string, body: string, target?: NoticeTarget): NoticeKind {
  if (target?.page === 'planner') return 'planner'
  if (target?.page === 'usage' || title.includes('预算')) return 'budget'
  if (/待确认|待审核|待审批/.test(title) || /等待审核|需要你审核/.test(body)) return 'review'
  if (title.includes('任务完成')) return 'finished'
  if (title.includes('任务已结束') || body.includes('任务已结束')) return 'ended'
  if (body.includes('配对请求') || title.includes('配对')) return 'pair'
  if (body.includes('等待你接收') || title.includes('待接收')) return 'request'
  if (target?.page === 'link' || title.includes('收件')) return 'inbox'
  return 'update'
}

// Capacitor retains the initial cold-start event until this listener exists. Keep that subscription
// through account transitions, forwarding to the active scope owner only once it has mounted.
const noticeObservers = new Set<(target: NoticeTarget) => void>()
let noticeAttached = false
let pendingNotice: NoticeTarget | undefined
function offerNotice() {
  if (!pendingNotice || noticeObservers.size === 0) return
  const target = pendingNotice
  pendingNotice = undefined
  for (const callback of noticeObservers) callback(target)
}
function observeNotices(callback: (target: NoticeTarget) => void) {
  noticeObservers.add(callback)
  if (!noticeAttached) {
    noticeAttached = true
    void bridge
      .addListener('notice', (target) => {
        pendingNotice = target
        offerNotice()
      })
      .catch(() => {
        noticeAttached = false
      })
  }
  queueMicrotask(offerNotice)
  return () => {
    noticeObservers.delete(callback)
  }
}

export const android: PlatformBridge = {
  kind: 'android',
  async readSecret(key) {
    return (await bridge.readSecret({ key })).value ?? null
  },
  writeSecret: (key, value) => bridge.writeSecret({ key, value }),
  transport,
  login: () => bridge.login(),
  saveFile: (name, mime, bytes) => stageFile(name, mime, bytes, 'save', (id) => bridge.finishFile({ id })),
  shareFile: (name, mime, bytes) =>
    stageFile(name, mime, bytes, 'share', (id) => bridge.finishFile({ id })),
  recognizeText: (bytes) =>
    stageFile(
      'ocr-image',
      'application/octet-stream',
      bytes,
      'recognize',
      async (id) => (await bridge.recognizeText({ id })).text,
    ),
  recognizeLayout: (bytes) =>
    stageFile('ocr-table', 'image/png', bytes, 'recognize', (id) => bridge.recognizeLayout({ id })),
  async dictate() {
    return (await bridge.dictate()).value
  },
  openUrl: (url) => bridge.openUrl({ url }),
  async scanPairing() {
    return (await bridge.scanPairing()).value
  },
  async capturePage() {
    const file = await bridge.capturePage()
    return { name: file.name, bytes: await receiveFile(file) }
  },
  requestWidgetPin: () => bridge.requestWidgetPin(),
  quickTarget: (id) => bridge.quickTarget({ id }),
  onShortcut(callback) {
    const listener = bridge.addListener('shortcut', ({ action }) => callback(action))
    return () => {
      void listener.then((handle) => handle.remove())
    }
  },
  async deviceName() {
    return (await bridge.deviceName()).value
  },
  installedBuild: () => bridge.installedBuild(),
  async findHosts() {
    return (await bridge.findHosts()).hosts
  },
  notify: (title, body, target) => bridge.notify({ kind: noticeKind(title, body, target), target }),
  async notificationPermission() {
    return (await bridge.notificationPermission()).state
  },
  async requestNotificationPermission() {
    return (await bridge.requestNotificationPermission()).granted
  },
  openNotificationSettings: () => bridge.openNotificationSettings(),
  onNotice: observeNotices,
  relaySession: (minutes, sources, allChannelsWatched) =>
    bridge.relaySession({ minutes, sources, allChannelsWatched }),
  relayAck: (ack) => bridge.relayAck(ack),
  relayStatus: () => bridge.relayStatus(),
  onRelayTick(callback) {
    let active = true
    const handler = bridge.addListener('relayTick', (value) => {
      if (active) callback(value)
    })
    void handler.catch(() => {})
    return () => {
      active = false
      void handler.then((h) => h.remove()).catch(() => {})
    }
  },
  onResume(callback) {
    let active = true
    const listener = bridge.addListener('resume', () => {
      if (active) callback()
    })
    return () => {
      active = false
      void listener.then((handle) => handle.remove()).catch(() => {})
    }
  },
  onBack(callback) {
    const listener = bridge.addListener('back', () => {
      if (!callback()) void bridge.background()
    })
    return () => {
      void listener.then((handle) => handle.remove())
    }
  },
  onShared(callback) {
    let active = true
    let queue = Promise.resolve()
    const listener = bridge.addListener('shared', (event) => {
      queue = queue
        .then(async () => {
          const payload = await receiveBatch(event, () => active)
          if (active && payload) callback(payload)
        })
        .catch(() => {
          if (active) callback({ issue: '未能读完这批文件，请从原应用重新分享。' })
        })
    })
    return () => {
      active = false
      void listener.then((handle) => handle.remove())
    }
  },
}
