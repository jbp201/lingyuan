export const labels = {
  trim: '清除行首行尾空白',
  spaces: '合并行内连续空格和制表符',
  empty: '删除空白行',
  repeat: '删除重复行，保留首次出现',
}
export type Settings = Record<keyof typeof labels, boolean>
export const defaults: Settings = { trim: true, spaces: true, empty: true, repeat: true }
export function clean(source: string, opt: Settings) {
  const known = new Set<string>()
  const result: string[] = []
  let dropped = 0,
    empty = 0
  for (let line of source.split(/\r\n?|\n/)) {
    if (opt.trim) line = line.trim()
    if (opt.spaces) line = line.replace(/[ \t\u3000]+/g, ' ')
    if (!line.trim()) {
      if (opt.empty) {
        empty++
        continue
      }
    } else if (opt.repeat) {
      if (known.has(line)) {
        dropped++
        continue
      }
      known.add(line)
    }
    result.push(line)
  }
  return { value: result.join('\n'), dropped, empty }
}
export function count(source: string) {
  let length = 0,
    letters = 0
  for (const c of source) {
    length++
    if (!/\s/u.test(c)) letters++
  }
  return {
    total: length,
    nonSpace: letters,
    chinese: source.match(/\p{Script=Han}/gu)?.length || 0,
    words: source.match(/[a-zA-Z]+(?:[’'\-][a-zA-Z]+)*/g)?.length || 0,
    lines: source ? source.split(/\r\n?|\n/).length : 0,
  }
}
