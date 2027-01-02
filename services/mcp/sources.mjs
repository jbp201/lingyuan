import { createPublicKey, verify } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { join } from 'node:path'
import builtins from './builtins.json' with { type: 'json' }
import { related } from './keywords.mjs'

// Pinned to src/catalog/signers.json. Never trust a key supplied by the public mount.
const signer = createPublicKey({
  key: Buffer.from(
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAETD5qUP7DYmLwEfgoj+BZdg4QuuQUclF6qKAl8saSzp+TLQ3hXtGdIN12LS+fs4WBVCfrtHLAqBwJ3q6UlX80Ug==',
    'base64',
  ),
  type: 'spki',
  format: 'der',
})
const decode = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)
const normalize = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const invalid = () => {
  throw new Error('Invalid public source')
}

// A request can only select a tool. Paths and parsers are fixed at startup.
// Open first so the metadata and bytes belong to the same file across rename().
function source(directory, filename, maxBytes, parse) {
  const path = join(directory, filename)
  let stamp, cached, pending
  async function load() {
    if (!(await lstat(directory)).isDirectory()) invalid()
    if (!constants.O_NOFOLLOW && !(await lstat(path)).isFile()) invalid()
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const info = await file.stat({ bigint: true })
      if (!info.isFile() || info.size < 1 || info.size > maxBytes) invalid()
      const next = [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join('/')
      if (stamp !== next) {
        const size = Number(info.size)
        const bytes = Buffer.alloc(size + 1)
        let used = 0
        while (used < bytes.length) {
          const { bytesRead } = await file.read(bytes, used, bytes.length - used)
          if (!bytesRead) break
          used += bytesRead
        }
        if (used !== size) invalid()
        cached = parse(decode(bytes.subarray(0, size)))
        stamp = next
      }
      return cached
    } finally {
      await file.close()
    }
  }
  return () => {
    pending ??= load().finally(() => {
      pending = undefined
    })
    return pending
  }
}

function readSkills(raw) {
  const envelope = JSON.parse(raw)
  if (
    envelope.signer !== 'v1' ||
    typeof envelope.payload !== 'string' ||
    typeof envelope.signature !== 'string'
  )
    invalid()
  const signature = Buffer.from(envelope.signature, 'base64')
  if (
    signature.length !== 64 ||
    signature.toString('base64') !== envelope.signature ||
    !verify('sha256', Buffer.from(envelope.payload), { key: signer, dsaEncoding: 'ieee-p1363' }, signature)
  )
    invalid()

  // Only parse the authenticated payload. Keep no prompt, practice data or examples.
  const { version, revision, skills } = JSON.parse(envelope.payload)
  if (version !== 1 || !Number.isSafeInteger(revision) || revision < 1) invalid()
  if (!Array.isArray(skills) || !skills.length || skills.length > 500) invalid()
  const ids = new Set()
  return [...skills, ...builtins].map(({ id, name, description }, position) => {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{1,60}$/.test(id) || ids.has(id)) invalid()
    if (![name, description].every((s) => typeof s === 'string' && s.trim() && !/[\p{Cc}<>]/u.test(s)))
      invalid()
    if (name.length > 80 || description.length > 320) invalid()
    ids.add(id)
    const heading = name + '  /' + id
    return {
      id,
      builtin: position >= skills.length,
      heading,
      terms: [normalize(name), id, '/' + id],
      index: normalize(heading + ' ' + description),
      description,
    }
  })
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#x27': "'", '#39': "'", nbsp: ' ' }
function visible(html) {
  return html
    .replace(/<\/(?:td|th)>/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos|#x27|#39|nbsp);/g, (_, key) => entities[key])
    .replace(/\s+/g, ' ')
    .trim()
}

// Parse just the generated handbook's chapter markup. Never copy href, scripts,
// fenced code, navigation or arbitrary HTML into the tool response.
function readManual(raw) {
  const html = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|pre|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  const chapters = []
  const ids = new Set()
  const pattern = /<details id="(chapter-[a-z0-9-]{1,96})" class="book-entry">([\s\S]*?)<\/details>/g
  for (const [, id, entry] of html.matchAll(pattern)) {
    const summary = /<span class="book-title"><b>([^<]+)<\/b><small>([^<]*)<\/small>/.exec(entry)
    const body = entry.split('<div class="book-body">')[1]
    if (!summary || !body || ids.has(id) || ids.size >= 500) invalid()
    ids.add(id)
    const heading = visible(summary[1])
    const subtitle = visible(summary[2])
    if (!heading || heading.length > 120) invalid()
    const lines = []
    for (const [, tag, block] of body.matchAll(/<(p|li|tr|h[3-6])>([\s\S]*?)<\/\1>/g)) {
      const text = visible(block)
      if (text) lines.push({ text, key: normalize(text), heading: tag.startsWith('h') })
    }
    if (!lines.length) invalid()
    const terms = [
      normalize(heading),
      normalize(subtitle),
      ...lines.filter((l) => l.heading).map((l) => l.key),
    ]
    chapters.push({
      id: id.slice('chapter-'.length),
      heading,
      url: 'https://tonkenbyg.com/lingyuan/manual.html#' + id,
      terms,
      index: [terms[0], terms[1], ...lines.map((line) => line.key)].join(' '),
      lines,
    })
  }
  if (!chapters.length || chapters.length !== (html.match(/<details\b/g) || []).length) invalid()
  return chapters
}

function excerpt(lines, words) {
  let best = lines.find((line) => !line.heading) || lines[0]
  let score = 0
  for (const line of lines) {
    const hits = words.filter((word) => line.key.includes(word)).length
    if (hits > score || (hits && hits === score && best.heading && !line.heading)) {
      score = hits
      best = line
      if (score === words.length && !best.heading) break
    }
  }
  const offset = Math.min(...words.map((word) => best.key.indexOf(word)).filter((n) => n >= 0))
  // Preserve the beginning of a short instruction, even for a match near its end.
  const start = score ? Math.max(0, Math.min(best.text.length - 160, offset - 44)) : 0
  const end = start + 160
  const text = best.text.slice(start, end).replace(/^\p{Cs}|\p{Cs}$/gu, '')
  return (start ? '…' : '') + text + (end < best.text.length ? '…' : '')
}

function search(rows, query) {
  const key = normalize(query)
  const joined = key.replaceAll(' ', '')
  const keywords = related(key, !!rows[0].lines)
  const words = [...new Set(key.split(' '))]
  const hits = []
  for (const row of rows) {
    const direct = keywords?.has(row.id)
    const titleMatch = row.terms[0].replaceAll(' ', '') === joined
    if (!direct && !titleMatch && !words.every((word) => row.index.includes(word))) continue
    // A chapter's own title outranks a mention in a subsection or paragraph.
    const [title] = row.terms
    let score = 0
    if (titleMatch || (!row.lines && row.terms.includes(key))) {
      score = 5 * words.length
    } else if (direct) {
      score = 4 * words.length
    } else {
      for (const word of words) {
        if (title.startsWith(word)) score += 3
        else if (title.includes(word)) score += 2
        else if (row.terms.some((term) => term.includes(word))) score++
      }
    }
    const term = keywords?.get(row.id)
    hits.push({ row, score, focus: term ? [term] : words })
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ row, focus }) =>
      row.lines
        ? [row.heading, row.url, excerpt(row.lines, focus)].join('\n')
        : [
            row.heading,
            row.description,
            row.builtin ? '内置技能，可直接使用。' : '市场扩展。首次使用时选「安装并使用」。',
          ].join('\n'),
    )
    .join('\n\n')
}

export function publicSources(root) {
  const skills = source(join(root, 'skills'), 'catalog.json', 800_000, readSkills)
  const manual = source(root, 'manual.html', 4 * 1024 * 1024, readManual)
  return {
    async counts() {
      const [items, chapters] = await Promise.all([skills(), manual()])
      const builtin = items.filter((item) => item.builtin).length
      return {
        skills: items.length,
        builtin,
        extensions: items.length - builtin,
        chapters: chapters.length,
      }
    },
    async find_skills(query) {
      return search(await skills(), query) || '没有匹配的技能。请缩短关键词，或用空格分开技能名和用途。'
    },
    async search_manual(query) {
      return search(await manual(), query) || '没有匹配的章节。可改用功能名或斜杠命令查询。'
    },
  }
}
