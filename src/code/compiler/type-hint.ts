import type { Node, Program, SourceFile, SymbolDisplayPart } from 'typescript-browser'
import { hintFor } from 'virtual:lingyuan-compiler'
import { redact } from '../../engine/common'
import { suspectedSecret } from '../../folder-guides/model'
import type { TypeHint } from './protocol'

// No markdown rendering or link handling. Check the complete compiler field
// before clipping; do not expose absolute paths, invisible controls or
// credential-shaped constants just because they appeared in a signature.
function plain(parts: readonly SymbolDisplayPart[] | undefined) {
  if (!parts?.length) return ''
  let value = ''
  for (const part of parts) {
    if (value.length + part.text.length > 12_000) return
    value += part.text
  }
  if (
    suspectedSecret(value) ||
    redact(value) !== value ||
    /[\p{Cf}\p{Cs}]|(?:[a-z]:[\\/]|\\\\|\bfile:\/\/|\bdata:[\w.+-]+[\/;,]|\bblob:https?:|\bjavascript:\S|(?:^|[\s'"(])\/(?:[\w.-]+\/)+)|[^\s@]+@[^\s@]+\.[^\s@]+/iu.test(
      value,
    )
  )
    return
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, (c) => (c === '\n' ? '\n' : ' '))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function typeHint(program: Program, file: SourceFile, token: Node) {
  const result = hintFor(program, file, token)
  if (!result) return
  let limited = false
  function shorten(text: string | undefined, length: number) {
    if (text === undefined) {
      limited = true
      return ''
    }
    if (text.length <= length) return text
    limited = true
    return (
      text
        .slice(0, length - 1)
        .replace(/[\uD800-\uDBFF]$/u, '')
        .trimEnd() + '…'
    )
  }
  // TypeScript adds an extra "import <name>" navigation line after
  // an alias. We already show its definition and import location.
  const display = plain(result.displayParts)
  const suffix = '\nimport ' + token.getText(file)
  const signature = shorten(
    result.symbolKind === 'alias' && display?.endsWith(suffix)
      ? display.slice(0, -suffix.length).trimEnd()
      : display,
    2300,
  )
  if (!signature) return { kind: result.symbolKind }
  const documentation = shorten(plain(result.documentation), 1900)
  const tags: string[] = []
  for (const tag of result.tags ?? []) {
    if (tags.length >= 8) {
      limited = true
      break
    }
    if (!/^(?:param|returns?|deprecated|throws?|typeParam|template)$/i.test(tag.name)) continue
    const text = shorten(plain(tag.text), 230)
    if (text || tag.name === 'deprecated') tags.push(('@' + tag.name + ' ' + text).trim())
  }
  const hover: TypeHint = {
    signature,
    documentation: documentation || undefined,
    tags: tags.length ? tags : undefined,
    limited: limited || undefined,
  }
  return { kind: result.symbolKind, hover }
}
