import { fail, type Atom } from '../syntax'

const many = Symbol('many')
const one = Symbol('one')
type Letter = string | typeof many | typeof one

/** Match Excel-style * and ? within one text value. Escapes use ~.
 * No regular expression or code is compiled from a cell's contents. */
export function patternTest(rule: Atom): ((v: Atom) => boolean) | undefined {
  if (typeof rule !== 'string' || !/[~*?]/.test(rule)) return
  const op = rule.match(/^(?:<>|>=|<=|>|<|=)/)?.[0] ?? ''
  if (op && op !== '=' && op !== '<>') return fail('#VALUE!', '通配符只适用于相等或不等的条件')
  const symbols = Array.from(rule.slice(op.length).toLowerCase())
  if (symbols.length > 255) return fail('#LIMIT!', '条件请控制在 255 字以内')
  const pattern: Letter[] = []
  for (let i = 0; i < symbols.length; i++) {
    const ch = symbols[i]
    if (ch === '~' && ['~', '?', '*'].includes(symbols[i + 1])) pattern.push(symbols[++i])
    else if (ch === '*') {
      if (pattern.at(-1) !== many) pattern.push(many)
    } else pattern.push(ch === '?' ? one : ch)
  }
  const matches = (text: string) => {
    const letters = Array.from(text.toLowerCase())
    let i = 0,
      j = 0,
      star = -1,
      mark = 0
    while (i < letters.length) {
      if (pattern[j] === one || pattern[j] === letters[i]) {
        i++
        j++
      } else if (pattern[j] === many) {
        star = j++
        mark = i
      } else if (star >= 0) {
        j = star + 1
        i = ++mark
      } else return false
    }
    while (pattern[j] === many) j++
    return j === pattern.length
  }
  return (v) => {
    const found = typeof v === 'string' && matches(v)
    return op === '<>' ? !found : found
  }
}
