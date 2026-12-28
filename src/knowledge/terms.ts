// The same segmentation is used during indexing, querying and overlap highlighting.
const wordRuns =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|[a-zA-Z0-9\u00C0-\u024F\u0370-\u052F]+(?:[._-][a-zA-Z0-9]+)*/gu
const eastAsian = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const skip = new Set([
  'a',
  'an',
  'the',
  'of',
  'and',
  'to',
  'is',
  'are',
  'was',
  'were',
  'in',
  'for',
  'at',
  'on',
  'with',
  'it',
  'be',
  'by',
  'or',
  'its',
  'as',
  'that',
  'from',
  'you',
  'this',
  'these',
  'into',
  'have',
  'has',
  'can',
  'will',
  'which',
  'what',
  'when',
  'where',
  'does',
  'do',
  'how',
  'why',
  '我们',
  '什么',
  '可以',
  '如何',
  '哪些',
  '一下',
  '关于',
  '进行',
  '怎么',
  '是否',
  '请问',
  '请帮',
  '资料',
  '根据',
  '分析',
  '总结',
  '研究',
  '结果',
  '结论',
  '文献',
  '论文',
  '中的',
  '对于',
  '以及',
  '请结',
  '帮我',
  '对比',
])

export const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
// Embedded PDF fonts often emit a separate glyph and whitespace for every Han character.
export const forSearch = (text: string) =>
  normalize(text).replace(/(\p{Script=Han}) (?=\p{Script=Han})/gu, '$1')

export function termsOf(text: string): Map<string, number> {
  const counts = new Map<string, number>()
  const add = (token: string) => {
    if (!token || token.length > 70) return
    counts.set(token, Math.min(255, 1 + (counts.get(token) || 0)))
  }
  for (const part of forSearch(text).matchAll(wordRuns)) {
    const word = part[0]
    if (eastAsian.test(word)) {
      const letters = Array.from(word)
      for (let i = 0; i < letters.length; i++) {
        add(letters[i])
        if (i) add(letters[i - 1] + letters[i])
      }
    } else {
      add(word)
      if (/[._-]/.test(word)) for (const token of word.split(/[._-]+/)) add(token)
      if (/^[a-z]{5,}s$/.test(word) && !word.endsWith('ss')) add(word.slice(0, -1))
    }
  }
  return counts
}

export function bucketOf(token: string) {
  let value = 0
  for (let i = 0; i < token.length; i++) value = (value * 31 + token.charCodeAt(i)) | 0
  return value & 31
}

export interface Query {
  phrase: string
  must: string[]
  omit: string[]
  terms: Map<string, number>
}

const queryWords = /(?:^|\s)(-?)(?:"([^"]+)"|“([^”]+)”|([^\s"“”]+))/g
export function parseQuery(input: string): Query {
  const must: string[] = [],
    omit: string[] = [],
    normal: string[] = []
  for (const match of input.trim().slice(0, 2400).matchAll(queryWords)) {
    const value = forSearch(match[2] || match[3] || match[4] || '')
    if (!value) continue
    if (match[1] === '-') {
      omit.push(value)
      continue
    }
    if (match[2] || match[3]) must.push(value)
    normal.push(value)
  }
  const phrase = normal.join(' ')
  const tokens = new Map<string, number>()
  for (const word of normal)
    for (const [token, count] of termsOf(word)) tokens.set(token, (tokens.get(token) || 0) + count)
  const useSingles = ![...tokens.keys()].some((token) => eastAsian.test(token) && [...token].length >= 2)
  const weighted = [...tokens]
    .flatMap(([token, count]) => {
      const one = eastAsian.test(token) && [...token].length === 1
      if (one && !useSingles) return []
      const weight =
        (skip.has(token) && tokens.size > 3 ? 0.13 : 1) *
        (one && tokens.size > 1 ? 0.15 : 1) *
        (1 + Math.log(count))
      return [[token, weight] as const]
    })
    .sort((a, b) => b[1] - a[1])
  return { phrase, must, omit, terms: new Map(weighted.slice(0, 52)) }
}

export function queryHighlights(input: string): string[] {
  const parsed = parseQuery(input)
  return [...new Set([parsed.phrase, ...parsed.must, ...parsed.terms.keys()])]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .slice(0, 20)
}

export function similarityTerms(text: string): string {
  return [...termsOf(text)]
    .filter(([term]) => term.length >= 2 && !skip.has(term))
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 30)
    .map(([term]) => term)
    .join(' ')
}
