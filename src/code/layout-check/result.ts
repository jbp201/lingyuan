import type { AuditEntry, ToolResult } from '../../engine/contracts'
import { checks, type CheckKind } from '../preview-protocol'
import { maxChars, maxRows, maxHTML, maxElements, maxCSS, pagePath, sizes, properties } from './contract'
import { relativeName } from '../files'

export const names: Record<CheckKind, string> = {
  overflow: '横向溢出',
  alt: '图片缺少说明',
  button: '按钮缺少名称',
  field: '表单控件缺少标签',
}
export type Related = { path: string; line: number; column: number; property: string; at: number[] }
export type Issue = {
  code: CheckKind
  tag: string
  line: number
  column: number
  at: number[]
  box?: number[]
  textOverflow?: boolean
  related?: Related[]
}
export type ViewResult = {
  width: number
  layout: number
  scrollWidth: number
  visited: number
  total: number
}
export type Report = {
  path: string
  views: ViewResult[]
  issues: Issue[]
  found: number
  css: number
  skippedCSS: number
  scripts: number
  media: number
  limited: boolean
  empty: boolean
}
export type Receipt = { report: Report; version: string; signature: string }
const prefix = (project: string) => 'layout-1:' + project + ':'
export const scopeNote = (report: Report) =>
  [
    '仅保存版静态布局，未运行脚本或加载图片、字体。',
    report.limited ? '部分结构或样式未覆盖。' : report.skippedCSS ? '部分样式表不可用。' : '',
    report.empty ? '未见可检查的静态正文，无法判断运行后的页面。' : '',
    report.issues.some((i) => i.related?.length) ? '相关样式是匹配线索，仍需核对成因。' : '',
  ].join('')

export function feedback(
  project: string,
  { report, version, signature }: Receipt,
  offset: number,
): ToolResult {
  const { issues, ...common } = report
  if (offset && offset >= issues.length) throw Error('保存版结果没有这一页，请从头检查。')
  const rows: (Issue & { problem: string })[] = []
  const pack = () =>
    JSON.stringify({
      source: 'saved-static',
      ...common,
      notice: scopeNote(report),
      offset: offset || undefined,
      nextOffset: offset + rows.length < issues.length ? offset + rows.length : undefined,
      issues: rows,
    })
  for (const item of issues.slice(offset, offset + maxRows)) {
    rows.push({ ...item, problem: names[item.code] })
    if (rows.length === 1 && pack().length > maxChars) delete rows[0].related
    if (pack().length > maxChars) {
      rows.pop()
      break
    }
  }
  if (pack().length > maxChars || (issues.length && !rows.length)) throw Error('结果过长，请缩短页面路径。')
  return { text: pack(), reference: prefix(project) + version + ':' + signature }
}

const int = (n: unknown, max: number, min = 0): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
const hex = /^[0-9a-f]{64}$/i
const local = /^(?:[0-9a-f]{64}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i
function validIssue(v: Issue) {
  if (!v || !checks.includes(v.code) || typeof v.tag !== 'string' || !/^[a-z][a-z0-9]{0,16}$/.test(v.tag))
    return false
  if (
    v.tag === 'page'
      ? v.line !== 0 || v.column !== 0 || v.code !== 'overflow'
      : !int(v.line, maxHTML, 1) || !int(v.column, maxHTML, 1)
  )
    return false
  if (
    !Array.isArray(v.at) ||
    !v.at.length ||
    v.at.length > sizes.length ||
    v.at.some((n) => !sizes.some((size) => size.width === n))
  )
    return false
  if (
    v.related !== undefined &&
    (v.code !== 'overflow' ||
      !Array.isArray(v.related) ||
      v.related.length > 2 ||
      v.related.some(
        (h) =>
          !h ||
          relativeName(h.path) !== h.path ||
          !/\.(?:css|html?)$/i.test(h.path) ||
          !int(h.line, maxCSS, 1) ||
          !int(h.column, maxCSS, 1) ||
          !properties.includes(h.property) ||
          !Array.isArray(h.at) ||
          !h.at.length ||
          h.at.length > 2 ||
          h.at.some((n) => !v.at.includes(n)),
      ))
  )
    return false
  if (v.code === 'overflow')
    return Array.isArray(v.box) && v.box.length === v.at.length && v.box.every((n) => int(n, 100_000_000))
  return !v.box
}
export function receipt(step: AuditEntry, project: string): Receipt | undefined {
  if (
    step.name !== 'check_layout' ||
    step.risk !== 'read' ||
    step.status !== 'success' ||
    !local.test(project) ||
    typeof step.reference !== 'string' ||
    !step.reference.startsWith(prefix(project)) ||
    typeof step.result !== 'string' ||
    step.result.length > 4096
  )
    return
  const parts = step.reference.slice(prefix(project).length).split(':')
  if (parts.length !== 2 || !local.test(parts[0]) || !hex.test(parts[1])) return
  try {
    // A partial or clipped tool message may still be read in the trace but
    // cannot create a navigation or recheck action.
    const data = JSON.parse(step.result)
    if (
      data.source !== 'saved-static' ||
      pagePath(data.path) !== data.path ||
      !Array.isArray(data.views) ||
      data.views.length !== sizes.length ||
      !Array.isArray(data.issues) ||
      data.issues.length > maxRows ||
      !data.issues.every(validIssue) ||
      !int(data.found, 162, data.issues.length) ||
      !int(data.css, 12) ||
      !int(data.skippedCSS, 96) ||
      !int(data.scripts, 16000) ||
      !int(data.media, 16000) ||
      typeof data.limited !== 'boolean' ||
      typeof data.empty !== 'boolean'
    )
      return
    for (const [i, v] of data.views.entries()) {
      if (
        v.width !== sizes[i].width ||
        !int(v.layout, v.width, 1) ||
        !int(v.scrollWidth, 100_000_000) ||
        !int(v.visited, maxElements) ||
        !int(v.total, 25000)
      )
        return
    }
    return { report: data, version: parts[0], signature: parts[1] }
  } catch {
    return
  }
}
