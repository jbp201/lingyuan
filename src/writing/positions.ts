// Selection APIs use LF offsets, including on Windows. Source anchors refer to the stored text.
export function rawOffset(text: string, dom: number) {
  if (!text.includes('\r')) return dom
  let pos = 0
  for (let i = 0; i < dom && pos < text.length; i++, pos++)
    if (text[pos] === '\r' && text[pos + 1] === '\n') pos++
  return pos
}
export function domOffset(text: string, raw: number) {
  return text.includes('\r') ? text.slice(0, raw).replace(/\r\n/g, '\n').length : raw
}
export function preserveLines(source: string, next: string) {
  if (!source.includes('\r')) return next
  const normalized = source.replace(/\r\n?/g, '\n')
  let from = 0,
    left = normalized.length,
    right = next.length
  while (from < left && from < right && normalized[from] === next[from]) from++
  while (left > from && right > from && normalized[left - 1] === next[right - 1]) {
    left--
    right--
  }
  return (
    source.slice(0, rawOffset(source, from)) +
    next.slice(from, right).replace(/\n/g, source.includes('\r\n') ? '\r\n' : '\n') +
    source.slice(rawOffset(source, left))
  )
}
