/** Preserve escaped separators and support line breaks within table cells. */
export const parts = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim())
export const cells = (line: string) =>
  parts(line).map((cell) => cell.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n'))
export const separator = (line?: string) =>
  !!line && line.includes('|') && parts(line).every((cell) => /^:?-{2,}:?$/.test(cell))
export function fenceStart(value: string) {
  return value
    .trim()
    .match(/^(`{3,}|~{3,})\s*([\w.+#-]*)/)
    ?.slice(1)
}
export function closes(line: string, fence: string) {
  const value = line.trim()
  return value.length >= fence.length && value.startsWith(fence) && !value.replaceAll(fence[0], '')
}

/** Resolve plain visible text before literal masking, so emphasis cannot
 * join pieces of a name again after it was checked. Keep fenced code literal. */
export function visibleText(text: string) {
  let fence = ''
  return text
    .split('\n')
    .map((line) => {
      if (fence) {
        if (closes(line, fence)) fence = ''
        return line
      }
      const start = fenceStart(line)?.[0]
      if (start) {
        fence = start
        return line
      }
      return line
        .replace(/\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~/g, (_m, a, b, c) => a || b || c)
        .replace(/(?<![`])`([^`\n]+)`(?![`])/g, '$1')
        .replace(/(^|[\s（(])\*([^*\n]+)\*(?=$|[\s，。)）])/g, '$1$2')
    })
    .join('\n')
}
