import { relativeName, validateText } from '../code/files'
import { taskHint } from '../core/task-mode'
import type { VectorRequest } from './file-intent'
import type { Tool } from '../engine'

export type Source = { path: string; text: string }
export type FileSet = { id: string; title: string; files: Source[]; localCopy?: true; extracted?: true }

const names: Record<string, string> = {
  html: 'index.html',
  htm: 'index.html',
  svg: 'illustration.svg',
  css: 'style.css',
  js: 'app.js',
  javascript: 'app.js',
  typescript: 'main.ts',
  ts: 'main.ts',
  tsx: 'App.tsx',
  jsx: 'App.jsx',
  vue: 'App.vue',
  svelte: 'App.svelte',
  python: 'main.py',
  python3: 'main.py',
  py: 'main.py',
  java: 'Main.java',
  kotlin: 'Main.kt',
  swift: 'main.swift',
  c: 'main.c',
  cpp: 'main.cpp',
  'c++': 'main.cpp',
  rust: 'main.rs',
  go: 'main.go',
  ruby: 'main.rb',
  r: 'analysis.R',
  cs: 'Program.cs',
  csharp: 'Program.cs',
  'c#': 'Program.cs',
  lua: 'main.lua',
  sql: 'query.sql',
  php: 'index.php',
  dart: 'main.dart',
  markdown: 'README.md',
  md: 'README.md',
  text: '说明.txt',
  txt: '说明.txt',
  json: 'data.json',
  csv: 'data.csv',
  tsv: 'data.tsv',
  yaml: 'config.yaml',
  yml: 'config.yml',
  toml: 'config.toml',
  xml: 'data.xml',
  latex: 'main.tex',
  tex: 'main.tex',
  srt: 'captions.srt',
  vtt: 'captions.vtt',
  mermaid: 'diagram.mmd',
  ini: 'config.ini',
  diff: 'changes.diff',
  bash: 'script.sh',
  sh: 'script.sh',
  shell: 'script.sh',
  powershell: 'script.ps1',
  zsh: 'script.zsh',
}
const suffix =
  '(?:html?|css|jsx?|tsx?|mjs|cjs|svg|csv|tsv|txt|py|java|kt|cs|cpp|c|h|hpp|r|go|rs|sh|zsh|ps1|gradle|sql|graphql|php|rb|dart|swift|vue|svelte|less|scss|lua|json|jsonl|ya?ml|xml|toml|ini|md|markdown|mdx|tex|bib|srt|vtt|mmd|diff|patch|conf|log|ics)'
const pathText = '(?:[\\p{L}\\p{N}.$_-]+/)*[\\p{L}\\p{N}.$_-]+\\.' + suffix
const fileMention = new RegExp(
  '(?:^|[\\s“「`"\'（(：:《【])(' + pathText + ')(?=$|[`"\'”》）)」】。\\s，,;：:])',
  'iu',
)
const explicitName = new RegExp(
  '(?:文件名|(?:保存|命名)(?:到|为)?|另存为|写入|创建|新建|输出|生成|save as|named?|called|filename)\\s*[：:=]?\\s*[`"\'“「《]?(' +
    pathText +
    ')',
  'iu',
)
const maxFiles = 30
const maxText = 500000

export function checkedFiles(raw: unknown): Source[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > maxFiles)
    throw Error('请一次交付 1 到 30 个文本文件。')
  let size = 0
  const paths = new Set<string>()
  const result: Source[] = []
  for (const item of raw) {
    if (typeof item?.path !== 'string' || typeof item?.text !== 'string')
      throw Error('每个文件都需要相对路径和完整文本。')
    const path = relativeName(item.path.trim().replaceAll('\\', '/').replace(/^\.\//, ''))
    if (/[\p{Cf}\p{Cs}]/u.test(path) || /^(?:__proto__|constructor|prototype)$/i.test(path))
      throw Error('请使用可见的项目文件名。')
    const key = path.normalize('NFC').toLowerCase()
    if (paths.has(key)) throw Error('一组文件内出现重名路径，请为每份文件使用不同名称。')
    paths.add(key)
    size += validateText(item.text)
    if (size > maxText) throw Error('这组文件超过 500 KB，请分批交付。')
    result.push({ path, text: item.text })
  }
  if (!result.some((f) => f.text.trim())) throw Error('没有可交付的正文。')
  return result
}

export function titleOf(path: string) {
  return path.split('/').at(-1) || '未命名文件'
}

function safeFileName(name: string | undefined) {
  if (!name) return
  try {
    return relativeName(name.replace(/^\.\//, ''))
  } catch {
    return
  }
}

export function snippetName(language: string, text: string) {
  const hint = language.trim().toLowerCase()
  if (/^\s*<\?xml[^>]*>\s*<svg\b|^\s*<svg\b/i.test(text)) return names.svg
  if (/^\s*(?:<!doctype html|<html\b)/i.test(text)) return names.html
  return Object.hasOwn(names, hint) ? names[hint] : 'snippet.txt'
}

function plainPath(label: string) {
  const raw = label
    .trim()
    .replace(/^\s*(?:[#>*]+\s*|\d+[.、]\s+)?/, '')
    .replace(/^[`"“]|[`”"：:]+$/gu, '')
    .trim()
  if (!raw || raw.length > 200 || /[<>?]/.test(raw)) return
  const m = fileMention.exec(raw)
  return safeFileName(m?.[1])
}

export function fencedSources(value: string): Source[] {
  const rows = value.split(/\r?\n/)
  const found: { name?: string; language: string; text: string }[] = []
  let open: { index: number; type: string; count: number; header: string; previous: string } | undefined
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i]
    if (open) {
      const trimmed = line.trim()
      if (
        !trimmed.startsWith(open.type) ||
        trimmed.length < open.count ||
        trimmed.split(open.type).join('')
      )
        continue
      const body = rows.slice(open.index + 1, i).join('\n')
      if (body.trim()) {
        const label = open.header.split(/\s/, 1)[0]
        const language = label.toLowerCase()
        const explicit = safeFileName(explicitName.exec(open.header)?.[1]) || plainPath(open.header)
        const prev = open.previous
        const indicated =
          prev.length < 140 &&
          (/^(?:[#>*`\s\d.、-]|file|文件)/iu.test(prev) || /[:：`]$/.test(prev) || !/\s/.test(prev))
            ? plainPath(prev)
            : undefined
        found.push({ name: explicit ?? indicated, language, text: body })
      }
      open = undefined
      if (found.length > maxFiles) return []
    } else {
      const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
      if (m)
        open = {
          index: i,
          type: m[1][0],
          count: m[1].length,
          header: m[2].trim(),
          previous: rows[i - 1] || rows[i - 2] || '',
        }
    }
  }
  if (open) return []
  if (!found.length) {
    const raw = value.trim()
    if (/^(?:<\?xml[^>]*>\s*)?<svg\b[\s\S]*<\/svg>$/i.test(raw)) found.push({ language: 'svg', text: raw })
    else if (/^(?:<!doctype html[^>]*>\s*)?<html\b[\s\S]*<\/html>$/i.test(raw))
      found.push({ language: 'html', text: raw })
  }
  if (!found.length) return []
  const one = found.length === 1
  const inText = one ? safeFileName(explicitName.exec(value.slice(-1024))?.[1]) : undefined
  const taken = new Set<string>()
  const parts: Source[] = []
  for (const item of found) {
    const guessed = snippetName(item.language, item.text)
    const labeled =
      item.name ??
      (inText &&
      (guessed === 'snippet.txt' ||
        inText.toLowerCase().endsWith(guessed.slice(guessed.lastIndexOf('.')).toLowerCase()))
        ? inText
        : undefined)
    const start = labeled || guessed
    let path = start
    for (let n = 2; taken.has(path.toLowerCase()); n++) path = start.replace(/(\.[^./]+)$/, '-' + n + '$1')
    taken.add(path.toLowerCase())
    parts.push({ path, text: item.text })
  }
  try {
    return checkedFiles(parts)
  } catch {
    return []
  }
}

export function replyFiles(value: string, request: string): Source[] {
  const items = fencedSources(value)
  const requested = explicitName.exec(request)?.[1] ?? fileMention.exec(request)?.[1]
  const name = safeFileName(requested)
  if (
    items.length === 1 &&
    name &&
    (items[0].path === 'snippet.txt' ||
      items[0].path.split('.').pop()?.toLowerCase() === name.split('.').pop()?.toLowerCase())
  )
    items[0].path = name
  return items
}

/** A named Markdown deliverable may arrive as a standalone document with
 * no outer fence. Accept a single titled body, never promises or links to
 * a nonexistent file. This only prepares a new local attachment. */
export function markdownDelivery(request: string, answer: string) {
  const name = safeFileName(explicitName.exec(request)?.[1] ?? fileMention.exec(request)?.[1])
  if (!name || !/\.(?:md|markdown)$/iu.test(name)) return
  const body = answer.trim()
  if (!/^#(?!#)[ \t]+\S[^\n]{0,159}\r?\n/u.test(body) || body.length < 32 || body.length > 128000) return
  if (
    !body
      .split('\n')
      .slice(1)
      .some((line) => /^[^#\s]/.test(line) && line.trim().length >= 5)
  )
    return
  if (
    /^(?:\x60{3}|~{3})|^#(?!#)\s+(?:说明|操作方法|制作步骤|如何|建议|方案说明)|(?:无法(?:为你|为您)?(?:直接)?(?:创建|保存|生成)|请(?:手动|自行|复制|另存)|(?:点击|点此|链接)下载|已为.{0,5}(?:生成|创建).{0,8}文件|sandbox:\/|file:\/\/|另存为|需要我.{0,10}[?？]\s*$)/imu.test(
      body,
    )
  )
    return
  try {
    return checkedFiles([{ path: name, text: body }])
  } catch {
    return
  }
}

export const fileInstruction = (hasWorkspace: boolean) =>
  '用户要文件时交付真实内容。网页、SVG、源码、Markdown、CSV、JSON 和字幕使用 create_files，一次给出所需文件的相对路径和完整正文。单独的 SVG 文件包含完整 svg 根元素，网页入口推荐 index.html。不要把代码当成办公文件。生成后告诉用户文件名和可用操作，不要求手工复制粘贴。' +
  (hasWorkspace
    ? '用户要求写入或修改当前项目时，先读取已有文件，再用 edit_files 提交差异。只要下载版或示例时可以用 create_files。'
    : '还没选项目时也能用 create_files 交付完整、可保存的文件。需要查看现有项目时，提醒用户先点项目文件夹。')

export function newFileTool(receive: (output: FileSet) => void, vector?: VectorRequest): Tool {
  return {
    name: 'create_files',
    risk: 'write',
    description:
      '交付新的本地文本文件或完整的多文件项目，可保存、预览或继续编辑。不会执行内容或改用户原件。办公格式请改用 create_work。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'files'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 100 },
        files: {
          type: 'array',
          minItems: 1,
          maxItems: maxFiles,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['path', 'text'],
            properties: {
              path: { type: 'string', minLength: 1, maxLength: 600, description: '相对路径，含扩展名' },
              text: {
                type: 'string',
                maxLength: maxText,
                description: '完整 UTF-8 正文，不加 Markdown 代码围栏',
              },
            },
          },
        },
      },
    },
    async prepare(args, context) {
      const files = checkedFiles(args.files)
      let verification = ''
      if (vector && files.length === 1 && /\.svg$/iu.test(files[0].path)) {
        const { verifyDrawing, vectorAdvice } = await import('./vector-check')
        const checked = await verifyDrawing(files[0].text, vector, context.signal)
        files[0] = { ...files[0], text: checked.text }
        validateText(checked.text)
        if (checked.root) verification = [...checked.fixes, 'SVG 已通过解码检查'].join('、')
        const tip = vectorAdvice(checked.text)
        if (tip) verification += '。' + tip.replace(/。$/u, '')
      }
      return {
        summary:
          '交付 ' +
          files.length +
          ' 个新文件 · ' +
          String(args.title) +
          (verification ? ' · ' + verification : ''),
        detail: files.map((f) => '【' + f.path + '】\n' + f.text).join('\n\n'),
        prepared: { files, verification },
      }
    },
    async execute(args, context) {
      const { files, verification } = context.prepared as { files: Source[]; verification: string }
      const id = crypto.randomUUID()
      context.signal.throwIfAborted()
      receive({ id, title: String(args.title).trim() || titleOf(files[0].path), files })
      return {
        text:
          '已在对话中交付 ' +
          files.map((f) => f.path).join('、') +
          '。可另存或预览，没有运行代码或修改外部项目。' +
          (verification ? verification + '。未检查视觉效果。' : ''),
        reference: 'files:' + id,
      }
    },
  }
}

export function wantsFile(request: string) {
  const hint = taskHint(request)
  return hint.direct && !hint.explain
}
