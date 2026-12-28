// Preserve the user's page order and make overlaps a single selection.
export function parsePages(value: string, count: number, limit = 200) {
  const pages = new Set<number>()
  if (!value.trim()) return { pages: [], error: '' }
  const parts = value.normalize('NFKC').split(/[,、;]+/u)
  for (const part of parts) {
    const token = /^\s*(\d+)\s*(?:[-–—~至]\s*(\d+))?\s*$/u.exec(part)
    if (!token) return { pages: [], error: '用逗号分隔页码或范围，例如 1, 3-5, 9。' }
    const first = Number(token[1])
    const last = Number(token[2] ?? token[1])
    if (Math.min(first, last) < 1 || Math.max(first, last) > count) {
      return { pages: [], error: `这份文件只有 ${count} 页，页码从 1 开始。` }
    }
    const step = first <= last ? 1 : -1
    for (let n = first; ; n += step) {
      pages.add(n)
      if (pages.size > limit) return { pages: [], error: `每次最多选 ${limit} 页，请分批处理。` }
      if (n === last) break
    }
  }
  return { pages: [...pages], error: '' }
}

export function asRanges(pages: number[]) {
  const parts: string[] = []
  for (let i = 0; i < pages.length; i++) {
    const first = pages[i]
    const step = pages[i + 1] - first
    if (Math.abs(step) === 1) {
      while (pages[i + 1] - pages[i] === step) i++
    }
    parts.push(pages[i] === first ? String(first) : `${first}-${pages[i]}`)
  }
  return parts.join(', ')
}
