export const words = (input: string) =>
  input.match(
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[a-zA-Z0-9\u00C0-\u024F\u0370-\u052F]+/gu,
  )?.length ?? 0

export function revealOffset(input: HTMLTextAreaElement, offset: number) {
  const style = getComputedStyle(input)
  const mirror = document.createElement('div')
  Object.assign(mirror.style, {
    position: 'fixed',
    visibility: 'hidden',
    pointerEvents: 'none',
    left: '0',
    top: '0',
    width: input.clientWidth + 'px',
    font: style.font,
    paddingInline: style.paddingInline,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    boxSizing: 'border-box',
    tabSize: style.tabSize,
  })
  mirror.textContent = input.value.slice(0, offset) + '\u200b'
  document.body.append(mirror)
  const top = mirror.offsetHeight
  mirror.remove()
  input.scrollTop = Math.max(0, top - input.clientHeight * 0.25)
}

/** Word footnotes cannot nest. If the caret is in an existing definition, attach to the last body line. */
export function insertFootnote(text: string, at: number, marker: string, note: string) {
  let start = 0,
    lastBody = 0,
    inDefinition = false
  for (const line of text.split('\n')) {
    if (/^ {0,3}\[\^[^\s\]]+\]:/.test(line)) inDefinition = true
    else if (line.trim() && !(inDefinition && /^(?: {2,}|\t)/.test(line))) inDefinition = false
    if (at <= start + line.length) break
    if (!inDefinition && line.trim()) lastBody = start + line.trimEnd().length
    start += line.length + 1
  }
  const position = inDefinition ? lastBody : at
  const body =
    text.slice(0, position) + marker + (inDefinition && !lastBody ? '\n\n' : '') + text.slice(position)
  return {
    text: body + '\n\n' + marker + ': ' + note.replace(/\n+/g, '\n  '),
    caret: position + marker.length,
    relocated: inDefinition,
  }
}
