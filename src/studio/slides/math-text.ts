import { typeset, type Equation } from '../documents/typesetting'
export const containsEquation = (text: string) =>
  /\$(?=\S)|\\[([]|\\begin\{(?:equation|align|gather)/.test(text)

/** Split only equations, without changing literal footnote markers or other text on the slide. */
export function formulaFragments(text: string): (string | Equation)[] {
  if (!containsEquation(text)) return [text]
  const parsed = typeset(text)
  if (!parsed.equations.size) return [text]
  const result: (string | Equation)[] = []
  let offset = 0
  for (const eq of parsed.equations.values()) {
    const at = text.indexOf(eq.raw, offset)
    if (at < 0) return [text]
    if (at > offset) result.push(text.slice(offset, at))
    result.push(eq)
    offset = at + eq.raw.length
  }
  if (text.length > offset) result.push(text.slice(offset))
  return result
}
