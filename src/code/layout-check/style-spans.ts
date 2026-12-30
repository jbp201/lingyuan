import { cssLanguage } from '@codemirror/lang-css'
import type { StyleRequest } from './contract'

const canonical = (name: string) =>
  name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*([,>+~])\s*/g, '$1')
function collect(text: string) {
  const declarations = new Map<string, number | null>()
  let invalid = false
  cssLanguage.parser.parse(text).iterate({
    enter(ref) {
      if (ref.type.isError) {
        invalid = true
        return false
      }
      if (ref.name !== 'RuleSet') return
      const block = ref.node.getChild('Block')
      if (!block) return
      const selector = canonical(text.slice(ref.from, block.from))
      if (!selector || selector.length > 180) return
      for (const declaration of block.getChildren('Declaration')) {
        const key = declaration.getChild('PropertyName')
        if (!key) continue
        const name = selector + '\n' + text.slice(key.from, key.to).toLowerCase()
        declarations.set(name, declarations.has(name) ? null : key.from)
      }
    },
  })
  if (invalid) declarations.clear()
  return declarations
}

// Cautious even for duplicate selectors in inactive breakpoints. If the
// same selector and property occur twice in one source, omit the hint.
export function styleSpans({ texts, queries }: StyleRequest) {
  const known = texts.map(collect)
  return queries.map(
    ({ sheet, selector, property }) => known[sheet]?.get(canonical(selector) + '\n' + property) ?? null,
  )
}
