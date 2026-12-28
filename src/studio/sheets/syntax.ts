import { parseAddress } from './delimited'

export type Atom = string | number | boolean | null
type Ref = { kind: 'ref'; sheet?: string; at: [number, number] }
export type Formula =
  | { kind: 'literal'; value: Atom }
  | Ref
  | { kind: 'range'; from: Ref; to: Ref }
  | { kind: 'unary'; op: string; arg: Formula }
  | { kind: 'binary'; op: string; left: Formula; right: Formula }
  | { kind: 'call'; fn: string; args: Formula[] }

interface Token {
  type: 'string' | 'number' | 'word' | 'op' | 'end'
  text: string
}

export class FormulaError extends Error {
  constructor(
    readonly code: string,
    detail: string,
  ) {
    super(detail)
  }
}

export function fail(code: string, detail: string): never {
  throw new FormulaError(code, detail)
}

const precedence: Record<string, number> = {
  '=': 1,
  '<>': 1,
  '<': 1,
  '<=': 1,
  '>': 1,
  '>=': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 5,
  '%': 7,
}

function tokens(text: string): Token[] {
  if (text.length > 8192) fail('#LIMIT!', '公式超过 8192 个字符')
  const result: Token[] = []
  const pattern =
    /\s+|"(?:[^"]|"")*"|'(?:[^']|'')*'|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[\p{L}_$][\p{L}\p{N}_.$]*|<=|>=|<>|[+\-*\/^&%=<>,;():!]/uy
  let offset = 0
  while (offset < text.length) {
    pattern.lastIndex = offset
    const chunk = pattern.exec(text)?.[0]
    if (!chunk) fail('#NAME?', '无法识别第 ' + (offset + 1) + ' 个字符')
    offset += chunk.length
    if (/^\s/.test(chunk)) continue
    if (chunk[0] === '"') result.push({ type: 'string', text: chunk.slice(1, -1).replaceAll('""', '"') })
    else if (chunk[0] === "'") result.push({ type: 'word', text: chunk.slice(1, -1).replaceAll("''", "'") })
    else if (/^[.\d]/.test(chunk)) result.push({ type: 'number', text: chunk })
    else if (/^[\p{L}_$]/u.test(chunk)) result.push({ type: 'word', text: chunk })
    else result.push({ type: 'op', text: chunk })
    if (result.length > 2048) fail('#LIMIT!', '公式过于复杂，请拆成多个单元格')
  }
  result.push({ type: 'end', text: '' })
  return result
}

export function parseFormula(expression: string): Formula {
  const input = tokens(expression.startsWith('=') ? expression.slice(1) : expression)
  let cursor = 0
  let depth = 0
  const peek = () => input[cursor]
  const take = () => input[cursor++]
  const match = (symbol: string) => {
    if (peek().type === 'op' && peek().text === symbol) {
      cursor++
      return true
    }
    return false
  }
  const expect = (symbol: string) => {
    if (!match(symbol)) fail('#VALUE!', '此处需要 ' + symbol)
  }
  function ref(first: Token): Ref {
    let name = first.text
    let sheet: string | undefined
    if (match('!')) {
      sheet = name
      name = take().text
    }
    const at = parseAddress(name)
    if (!at) fail('#NAME?', '未知名称 ' + name)
    return { kind: 'ref', sheet, at }
  }
  function atom(): Formula {
    if (match('(')) {
      const node = parse(0)
      expect(')')
      return node
    }
    if (match('-')) return { kind: 'unary', op: '-', arg: parse(6) }
    if (match('+')) return { kind: 'unary', op: '+', arg: parse(6) }
    const token = take()
    if (token.type === 'number') return { kind: 'literal', value: Number(token.text) }
    if (token.type === 'string') return { kind: 'literal', value: token.text }
    if (token.type !== 'word') fail('#VALUE!', '需要数值、引号内的文本或单元格地址')
    const word = token.text.toUpperCase()
    if (match('(')) {
      const args: Formula[] = []
      if (!match(')')) {
        do {
          args.push(parse(0))
        } while (match(',') || match(';'))
        expect(')')
      }
      return { kind: 'call', fn: word, args }
    }
    if ((word === 'TRUE' || word === 'FALSE') && peek().text !== '!')
      return { kind: 'literal', value: word === 'TRUE' }
    const from = ref(token)
    if (!match(':')) return from
    if (peek().type !== 'word') fail('#REF!', '范围缺少终点')
    return { kind: 'range', from, to: ref(take()) }
  }
  function parse(min: number): Formula {
    if (++depth > 100) fail('#LIMIT!', '括号或函数嵌套层数过多')
    let left = atom()
    while (peek()?.type === 'op') {
      const op = peek().text
      const level = precedence[op]
      if (!level || level < min) break
      take()
      if (op === '%') left = { kind: 'unary', op, arg: left }
      else left = { kind: 'binary', op, left, right: parse(level + 1) }
    }
    depth--
    return left
  }
  const result = parse(0)
  if (peek()?.type !== 'end') fail('#VALUE!', '公式末尾有多余字符')
  return result
}
