import type { CodeWorkspace } from '../workspace'
import type { FileSnapshot } from '../contracts'
import { relativeName, utf8 } from '../files'
import { maxCSS, maxHTML, maxSheets, type LayoutInput } from './contract'
import { markup } from './render'

type Session = { workspace: CodeWorkspace; lease: string; signal: AbortSignal; check: () => void }

// A URL resolver can silently clamp too many "../" segments to the root.
// Resolve each segment explicitly and reject crossing the project root.
export function stylesheetPath(page: string, href: string) {
  try {
    const path = decodeURIComponent(href.trim().split(/[?#]/, 1)[0])
    if (!/\.css$/i.test(path) || path.length > 600 || /^[\\/]|[\\:?#\p{Cc}\p{Cf}\p{Cs}]/u.test(path)) return
    const stack = page.split('/').slice(0, -1)
    for (const part of path.split('/')) {
      if (part === '.') continue
      if (!part) return
      if (part === '..') {
        if (!stack.length) return
        stack.pop()
      } else stack.push(part)
    }
    return relativeName(stack.join('/'))
  } catch {
    return
  }
}
const changed = () => Error('页面或样式已变化，请重新检查保存版。')
async function read(path: string, { workspace, lease, check }: Session) {
  check()
  const file = await workspace.read(path, lease).catch(() => null)
  check()
  if (file && file.path !== path) throw changed()
  return file
}
export async function loadSaved(path: string, session: Session, expected?: string) {
  const { check, signal } = session
  const page = await read(path, session)
  if (!page) throw Error('无法读取保存版 HTML，请先用 list_files 核对项目相对路径。')
  if (expected && page.version !== expected) throw changed()
  if (page.size > maxHTML || utf8.encode(page.text).length > maxHTML)
    throw Error('HTML 超过 320 KiB，请缩小页面。')
  const projection = await markup(page.text, signal)
  check()
  const files = new Map<string, FileSnapshot | null>([[path, page]])
  const origins: { path: string; start: number }[] = []
  const layout: LayoutInput = {
    html: projection.html,
    body: projection.body,
    children: projection.children,
    styles: [],
  }
  let bytes = 0,
    links = 0,
    missing = 0
  for (const entry of projection.styles) {
    let text = entry.text
    let origin = path
    if (entry.href !== undefined) {
      const source = stylesheetPath(path, entry.href)
      if (!source) {
        missing++
        continue
      }
      if (!files.has(source)) {
        if (files.size > maxSheets) throw Error('此页面直接引用的本地 CSS 超过 12 份，请缩小范围。')
        const css = await read(source, session)
        files.set(source, css)
        if (css) links++
      }
      text = files.get(source)?.text
      origin = source
    }
    if (text === undefined) {
      missing++
      continue
    }
    bytes += utf8.encode(text).length
    if (bytes > maxCSS) throw Error('页面样式超过 480 KiB，请精简样式表。')
    layout.styles.push({ text, media: entry.media })
    origins.push({ path: origin, start: entry.from ?? 0 })
  }
  const versions = [...files].map(([name, file]) => [name, file?.version ?? null] as const)
  const stamp = await crypto.subtle.digest('SHA-256', utf8.encode(JSON.stringify(versions)))
  const signature = Array.from(new Uint8Array(stamp), (n) => n.toString(16).padStart(2, '0')).join('')
  check()
  return {
    path,
    version: page.version,
    signature,
    origins,
    file: (name: string) => files.get(name),
    layout,
    projection,
    links,
    missing,
    async verify() {
      for (const [name, version] of versions) {
        const now = await read(name, session)
        if ((now?.version ?? null) !== version) throw changed()
      }
      check()
    },
  }
}
export type Saved = Awaited<ReturnType<typeof loadSaved>>
