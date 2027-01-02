/** Keep offsets in the textarea's UTF-16, LF text. An end exactly at the
 * start of the next line does not make that line part of the selection. */
export function lineIndent(value: string, start: number, end: number, outdent: boolean) {
  if (!value || start < 0 || end < start || end > value.length) return
  const from = start ? value.lastIndexOf('\n', start - 1) + 1 : 0
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end
  const br = value.indexOf('\n', last)
  const to = br < 0 ? value.length : br
  const block = value.slice(from, to)
  const lines = block.split('\n')
  let pos = from,
    left = start,
    right = end
  for (let i = 0; i < lines.length; i++) {
    const old = lines[i]
    if (old) {
      const next = outdent ? old.replace(/^(?:\t| {1,2})/, '') : '  ' + old
      const delta = next.length - old.length
      // A selection anchored at column one keeps the new indentation in
      // scope. A caret, or an endpoint inside a line, follows its text.
      if (pos <= start && (start !== pos || start === end)) left += Math.max(delta, pos - start)
      right += Math.max(delta, pos - end)
      lines[i] = next
    }
    pos += old.length + 1
  }
  const insert = lines.join('\n')
  if (insert !== block) return { from, to, insert, left, right, multi: lines.length > 1 }
}
