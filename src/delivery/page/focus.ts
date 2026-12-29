import type { Location } from '../../code/preview-source'
import type { FileSet, Source } from '../files'

export const labels = { html: 'HTML 标签', outer: '静态外层', inline: '行内样式', rule: '样式规则' }
export type Anchor = Location & {
  kind: keyof typeof labels
  instance?: { number: number; total: number }
}
export type PageFocus = { width: number; anchors: Anchor[] }
export type PageDraft = {
  owner: string
  path: string
  stale: boolean
  focus?: PageFocus
  requirement: string
  edit: (text: string) => void
  complete: () => void
}

export function sameFiles(a: FileSet, b: FileSet) {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.files.length === b.files.length &&
    a.files.every((item, i) => item.path === b.files[i].path && item.text === b.files[i].text)
  )
}

export function initialFiles(page: PageDraft) {
  const paths = page.focus?.anchors.filter((a) => a.exact).map((a) => a.path) ?? []
  return Array.from(new Set([page.path, ...paths]))
}

export function selectedFocus(focus: PageFocus | undefined, paths: string[]): PageFocus | undefined {
  if (!focus) return
  const anchors = focus.anchors.filter((a) => paths.includes(a.path))
  if (anchors.length) return { width: focus.width, anchors }
}

export function anchorName(a: Anchor) {
  return labels[a.kind] + (a.exact ? '' : '（约）') + ' · ' + a.path + ' · ' + a.line + ':' + a.column
}

function stale() {
  return Error('定位已不适用于这份源码，请返回网页重新点选。')
}

export function range(text: string, a: Anchor) {
  if (
    !Object.hasOwn(labels, a.kind) ||
    typeof a.exact !== 'boolean' ||
    !Number.isSafeInteger(a.line) ||
    a.line <= 0 ||
    !Number.isSafeInteger(a.column) ||
    a.column <= 0 ||
    !Number.isSafeInteger(a.length) ||
    a.length < 1 ||
    a.length > 240
  )
    throw stale()
  let start = 0
  for (let i = 1; i < a.line; i++) {
    start = text.indexOf('\n', start) + 1
    if (start === 0) throw stale()
  }
  const from = start + a.column - 1
  const end = text.indexOf('\n', start)
  const to = from + a.length
  if (to > text.length || (end >= 0 && from >= end)) throw stale()
  if (
    a.instance &&
    (a.kind !== 'html' ||
      !a.exact ||
      !Number.isSafeInteger(a.instance.number) ||
      !Number.isSafeInteger(a.instance.total) ||
      a.instance.number < 1 ||
      a.instance.number > a.instance.total ||
      a.instance.total > 12000)
  )
    throw stale()
  return { from, to }
}

// Only checked, local source coordinates can become a model attachment. Never
// copy DOM contents, form input, URLs, console output or runtime styles into it.
export function focusNote(focus: PageFocus, selected: Source[]) {
  if (
    !Number.isSafeInteger(focus.width) ||
    focus.width < 1 ||
    focus.width > 8192 ||
    !Array.isArray(focus.anchors) ||
    !focus.anchors.length ||
    focus.anchors.length > 10
  )
    throw stale()
  const rows = focus.anchors.map((a) => {
    const source = selected.find((f) => f.path === a.path)
    if (!source) throw stale()
    const { from, to } = range(source.text, a)
    const tag = a.kind === 'html' && /^<([a-z][\w.:-]{0,79})\b/i.exec(source.text.slice(from, to))?.[1]
    const instance =
      tag && a.instance
        ? ' · 第 ' + a.instance.number + ' 个 ' + tag + '（共 ' + a.instance.total + ' 个）'
        : ''
    return anchorName(a) + '，长 ' + a.length + ' 个字符' + instance
  })
  return [
    '【网页局部修订 · 预览宽 ' + focus.width + ' px】',
    ...rows,
    '行列从 1 开始。请先核对位置，只调整用户指定区域。共用样式要限定作用范围，保留其他实例的外观和行为。',
  ].join('\n')
}
