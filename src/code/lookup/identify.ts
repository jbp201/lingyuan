import type { Node, Program, SourceFile } from 'typescript-browser'
import { getTokenAtPosition, isIdentifier, isPrivateIdentifier } from 'virtual:lingyuan-compiler'
import type { LookupPoint } from '../compiler/protocol'

type Resolution =
  { position: number; byName?: boolean } | { matches: Node[]; unbound: boolean; truncated: boolean }

const identifier = (node: Node) => isIdentifier(node) || isPrivateIdentifier(node)

/** Runs only inside the same in-memory compiler as editor navigation.
 * A string occurrence, comment or matching substring is never a binding.
 * For name-only queries, accept multiple occurrences only when they resolve
 * to the very same TypeScript symbol object in this source file. */
export function identify(
  file: SourceFile,
  program: Program,
  point: LookupPoint,
  at: (line: number, column: number) => number,
  occurrence = false,
): Resolution {
  const { symbol, line, column } = point
  const first = line === undefined ? 0 : at(line, 1)
  const next = line === undefined ? -1 : file.text.indexOf('\n', first)
  const last = next < 0 ? file.text.length : next
  if (column !== undefined && line !== undefined) {
    const position = first + column - 1
    if (position < last) {
      const token = getTokenAtPosition(file, position)
      if (
        identifier(token) &&
        position >= token.getStart(file) &&
        position < token.end &&
        (!symbol || token.getText(file) === symbol)
      )
        return { position: token.getStart(file) }
    }
    // A model often knows the identifier and line but guesses a column,
    // especially around CJK or astral text. Require the same binding on
    // that line. Without a name, only report candidate tokens, never guess.
  }
  if (!symbol && line === undefined) throw Error('请提供标识符名称或准确的行列。')
  const matches: Node[] = []
  // Iterative traversal also handles deeply nested expressions. A very
  // frequent name asks for a cursor instead of guessing or scanning forever.
  const todo: Node[] = [file]
  const cap = 300
  let truncated = false
  while (todo.length) {
    const node = todo.pop()!
    if (node.end <= first || node.pos >= last) continue
    if (identifier(node)) {
      if (node.getStart(file) < last && (!symbol || node.getText(file) === symbol)) {
        if (matches.length === cap) {
          truncated = true
          break
        }
        matches.push(node)
      }
      continue
    }
    const children: Node[] = []
    node.forEachChild((child) => {
      children.push(child)
    })
    for (let i = children.length - 1; i >= 0; i--) todo.push(children[i])
  }
  if (!symbol)
    return { matches: matches.slice(0, 40), unbound: false, truncated: truncated || matches.length > 40 }
  if (!matches.length) return { matches, unbound: false, truncated: false }
  if (matches.length === 1) return { position: matches[0].getStart(file), byName: column !== undefined }
  const checker = program.getTypeChecker()
  const all = new Map<unknown, Node>()
  const unknown: Node[] = []
  for (const node of matches) {
    const binding = checker.getSymbolAtLocation(node)
    if (!binding) unknown.push(node)
    else if (!all.has(binding)) all.set(binding, node)
  }
  // Local types may be narrowed differently at two uses of one binding.
  // An exact cursor takes precedence over name-only guesses for hover.
  if (occurrence)
    return {
      matches: matches.slice(0, 40),
      unbound: !!unknown.length,
      truncated: truncated || matches.length > 40,
    }
  if (!truncated && !unknown.length && all.size === 1)
    return { position: matches[0].getStart(file), byName: column !== undefined }
  const candidates = [...all.values(), ...unknown].sort((a, b) => a.pos - b.pos)
  return {
    matches: candidates.slice(0, 40),
    unbound: !!unknown.length,
    truncated: truncated || candidates.length > 40,
  }
}
