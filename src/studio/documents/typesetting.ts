/** Scan Markdown once, before splitting table cells or paragraphs. Private markers exist only in memory. */
export interface Equation {
  source: string
  raw: string
  line: number
  display: boolean
  problem?: string
}
export interface ExportNotice {
  line: number
  source: string
  reason: string
}
export interface Prepared {
  text: string
  sourceLines: number[]
  equations: Map<string, Equation>
  calls: Map<string, { key: string; number: number }>
  notes: Map<string, { number: number; body: string }>
  warnings: ExportNotice[]
  split: (raw: string) => string[]
}

const mask = (value: string) => value.replace(/[^\n]/g, ' ')
function protectCode(text: string) {
  let fence = ''
  return text
    .split('\n')
    .map((line) => {
      const found = line.match(/^ {0,3}(`{3,}|~{3,})/)
      if (fence) {
        if (found && found[1][0] === fence[0] && found[1].length >= fence.length) fence = ''
        return mask(line)
      }
      if (found) {
        fence = found[1]
        return mask(line)
      }
      return line.replace(/(`+)(.+?)\1/g, mask)
    })
    .join('\n')
}
function escaped(input: string, at: number) {
  let n = 0
  while (at > 0 && input[--at] === '\\') n++
  return n % 2 !== 0
}
function lineIndex(input: string) {
  const starts = [0]
  for (let i = 0; i < input.length; i++) if (input[i] === '\n') starts.push(i + 1)
  return (at: number) => {
    let lo = 0,
      hi = starts.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (starts[mid] <= at) lo = mid + 1
      else hi = mid
    }
    return lo
  }
}

export function typeset(input: string): Prepared {
  const value = input.replace(/\r\n?/g, '\n')
  const guarded = protectCode(value)
  const lineAt = lineIndex(value)
  let prefix = '\ue000'
  while (value.includes(prefix)) prefix += '\ue000'
  const make = (n: number) => prefix + n + '\ue001'
  const pattern = new RegExp('(' + prefix + '\\d+\ue001)', 'g')
  const equations = new Map<string, Equation>()
  const calls: Prepared['calls'] = new Map()
  const notes: Prepared['notes'] = new Map()
  const warnings: ExportNotice[] = []
  const found: Array<{ start: number; end: number; value: string }> = []
  const begin = /\$\$?|\\\(|\\\[|\\begin\{(equation\*?|align\*?|gather\*?)\}/g
  let match: RegExpExecArray | null
  while ((match = begin.exec(guarded))) {
    const start = match.index,
      open = match[0]
    if (escaped(guarded, start)) continue
    const closing = match[1]
      ? '\\end{' + match[1] + '}'
      : open === '\\('
        ? '\\)'
        : open === '\\['
          ? '\\]'
          : open
    const display = !(open === '$' || open === '\\(')
    if (open === '$' && /\s/.test(guarded[begin.lastIndex] || '')) continue
    let last = guarded.indexOf(closing, begin.lastIndex)
    while (last >= 0 && escaped(guarded, last)) last = guarded.indexOf(closing, last + closing.length)
    const newline = guarded.indexOf('\n', begin.lastIndex)
    const stop = newline < 0 ? value.length : newline
    const incomplete = last < 0 || (!display && last > stop)
    if (incomplete && open === '$' && !/\\[a-zA-Z]+|\^|_/.test(guarded.slice(begin.lastIndex, stop)))
      continue
    if (!incomplete && open === '$' && /\s/.test(guarded[last - 1] || '')) continue
    const end = incomplete ? stop : last + closing.length
    const raw = value.slice(start, end)
    const source = value.slice(begin.lastIndex, incomplete ? stop : last).trim()
    const problem = incomplete
      ? '公式缺少结束符 ' + closing
      : !source
        ? '公式没有内容。'
        : match[1] && !match[1].startsWith('equation')
          ? '暂不支持 ' + match[1] + ' 多行对齐环境。'
          : undefined
    const key = make(found.length)
    equations.set(key, { source, raw, line: lineAt(start), display, problem })
    found.push({ start, end, value: key })
    begin.lastIndex = end
  }
  const pieces: string[] = []
  let cursor = 0
  for (const hit of found) {
    pieces.push(value.slice(cursor, hit.start), hit.value)
    cursor = hit.end
  }
  pieces.push(value.slice(cursor))
  const body = pieces.join('')
  const lines = body.split('\n')
  let removedLines = 0
  const sourceLines = lines.map((line, i) => {
    const original = i + 1 + removedLines
    for (const marker of line.match(pattern) || []) {
      const eq = equations.get(marker)
      if (eq) removedLines += eq.raw.split('\n').length - 1
    }
    return original
  })
  const exposed = protectCode(body).split('\n')
  const definitions = new Map<string, { line: number; end: number; body: string }>()
  const skipLines = new Set<number>()
  for (let i = 0; i < lines.length; i++) {
    const def = exposed[i].match(/^ {0,3}\[\^([^\s\]]{1,80})\]:[ \t]*/)
    if (!def) continue
    const key = def[1]
    let end = i + 1
    const content = [lines[i].slice(lines[i].indexOf(']:') + 2).trimStart()]
    while (end < lines.length && /^( {2,}|\t)\S/.test(lines[end])) content.push(lines[end++].trimStart())
    for (let at = i; at < end; at++) skipLines.add(at)
    if (definitions.has(key))
      warnings.push({
        line: sourceLines[i],
        source: lines[i],
        reason: '脚注标识重复，保留后续定义的原文。',
      })
    else definitions.set(key, { line: i, end, body: content.join(' ') })
    i = end - 1
  }
  let serial = found.length
  for (let i = 0; i < lines.length; i++) {
    if (skipLines.has(i)) continue
    const mention = /\[\^([^\s\]]{1,80})\]/g
    let body = '',
      at = 0
    for (const call of exposed[i].matchAll(mention)) {
      const name = call[1],
        start = call.index!
      if (escaped(lines[i], start)) continue
      const def = definitions.get(name)
      if (!def) {
        warnings.push({ line: sourceLines[i], source: call[0], reason: '脚注缺少定义，保留原标记。' })
        continue
      }
      if (!notes.has(name)) notes.set(name, { number: notes.size + 1, body: def.body })
      const key = make(serial++)
      calls.set(key, { key: name, number: notes.get(name)!.number })
      body += lines[i].slice(at, start) + key
      at = start + call[0].length
    }
    if (at) lines[i] = body + lines[i].slice(at)
  }
  for (const [key, def] of definitions) {
    if (notes.has(key)) lines.fill('', def.line, def.end)
    else
      warnings.push({
        line: sourceLines[def.line],
        source: '[^' + key + ']',
        reason: '此脚注未被引用，保留为正文。',
      })
  }
  return {
    text: lines.join('\n'),
    sourceLines,
    equations,
    calls,
    notes,
    warnings,
    split: (text) => text.split(pattern),
  }
}

/** A lone display delimiter would make Markdown consume every subsequent heading.
 * Keep that delimiter literal until the author closes it. */
export function openDisplay(input: string) {
  if (!input.includes('$$')) return -1
  let open = -1
  for (const hit of protectCode(input).matchAll(/^( {0,3})\$\$(?!\$)([^\n]*)$/gm)) {
    const tail = hit[2].trim()
    if (open >= 0) {
      if (!tail) open = -1
    } else if (!tail.includes('$$')) open = hit.index + hit[1].length
  }
  return open
}

export function previewMath(input: string) {
  if (!input.includes('$$') && !/\\[([]|\\begin\{equation/.test(input)) return input
  const visible = protectCode(input)
  const pair =
    /\\\(([^\n]+?)\\\)|\\\[([\s\S]*?)\\\]|^[ \t]*\$\$([^\n]+?)\$\$[ \t]*$|\\begin\{equation\*?\}([\s\S]+?)\\end\{equation\*?\}/gm
  const parts: string[] = []
  let cursor = 0
  for (const m of visible.matchAll(pair)) {
    const at = m.index!
    if (escaped(input, at)) continue
    const expression = (m[1] || m[2] || m[3] || m[4] || '').trim()
    if (!expression) continue
    parts.push(
      input.slice(cursor, at),
      m[1] ? '$' + expression + '$' : '\n\n$$\n' + expression + '\n$$\n\n',
    )
    cursor = at + m[0].length
  }
  const output = parts.join('') + input.slice(cursor)
  const open = openDisplay(output)
  return open < 0 ? output : output.slice(0, open) + '\\$\\$' + output.slice(open + 2)
}

export function formulaMessage(error: unknown) {
  const text = error instanceof Error ? error.message : '暂不能转换该表达式。'
  const command = text.match(/Undefined control sequence:\s*(\\[a-zA-Z]+)/)
  if (command) return '未识别的命令 ' + command[1] + '。'
  if (/KaTeX parse error/i.test(text)) {
    const where = text.match(/at position (\d+)/)?.[1]
    return (where ? '第 ' + where + ' 个字符附近' : '公式末尾') + '有语法错误或缺少参数。'
  }
  return text.slice(0, 140)
}
