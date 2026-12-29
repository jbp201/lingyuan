import { pinyin } from 'pinyin-pro'
import type { Answer, Finding, Inquiry } from './phrases'

const spell = (value: string) =>
  pinyin(value, { type: 'array', toneType: 'none' }).map((x) => x.toLowerCase().replaceAll('ü', 'v'))
const sounds = (p: string) =>
  p
    .replace(/^(zh|ch|z|c)/, 'z')
    .replace(/^(sh|s)/, 's')
    .replace(/^[kg]/, 'g')
    .replace(/^[nl]/, 'l')
    .replace(/^[dt]/, 't')
    .replace(/^[jq]/, 'j')
    .replace(/^[bp]/, 'p')
    .replace(/ng$/, 'n')
type Target = { to: string; letters: string[] }
export function scan({ items, terms, similar }: Inquiry): Answer {
  const lookup = new Map<string, Target[]>()
  const sizes = new Set<number>()
  const keys = (a: string[]) => a.map((s) => (similar ? sounds(s) : s))
  for (const t of terms) {
    if (t.before) continue
    const letters = spell(t.after)
    const key = keys(letters).join(' ')
    const list = lookup.get(key) || []
    list.push({ to: t.after, letters })
    lookup.set(key, list)
    sizes.add(letters.length)
  }
  const literal = terms.filter((t) => t.before)
  const findings: Finding[] = []
  for (const { id, text } of items) {
    const found: Finding[] = []
    for (const rule of literal) {
      const before = rule.before!
      let at = 0
      while ((at = text.indexOf(before, at)) !== -1) {
        found.push({ id, before, after: rule.after, start: at, match: 'literal' })
        at += before.length
        if (found.length > 540) break
      }
      if (found.length > 540) break
    }
    if (sizes.size && found.length <= 540)
      for (const group of text.matchAll(/[\u3400-\u9fff]{2,}/gu)) {
        const symbols = spell(group[0])
        if (symbols.length !== group[0].length) continue
        const sound = keys(symbols)
        for (let start = 0; start < sound.length; start++) {
          for (const size of sizes) {
            if (start + size > sound.length) continue
            const targets = lookup.get(sound.slice(start, start + size).join(' '))
            if (!targets) continue
            for (const target of targets) {
              const before = group[0].slice(start, start + size)
              if (before === target.to) continue
              const different = target.letters.filter((x, i) => x !== symbols[start + i]).length
              if (different > 1 || (different && !similar)) continue
              found.push({
                id,
                before,
                after: target.to,
                start: group.index! + start,
                match: different ? 'similar' : 'same',
              })
            }
          }
          if (found.length > 540) break
        }
        if (found.length > 540) break
      }
    const seen = new Set<string>()
    for (const row of found.sort((a, b) => a.start - b.start || b.before.length - a.before.length)) {
      const key = JSON.stringify([row.start, row.before, row.after])
      if (seen.has(key)) continue
      seen.add(key)
      if (findings.length === 500) return { findings, more: true }
      findings.push(row)
    }
  }
  return { findings, more: false }
}
self.onmessage = (e: MessageEvent<Inquiry>) => {
  try {
    self.postMessage(scan(e.data))
  } catch {
    self.postMessage({ issue: '当前词表无法分析。请检查文字或选择更少的段落。' } satisfies Answer)
  }
}
