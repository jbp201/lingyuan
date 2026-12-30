import type { Tool } from '../../engine/contracts'
import { relativeName } from '../files'

export const schema: Omit<Tool, 'execute'> = {
  name: 'check_layout',
  risk: 'read',
  description:
    '只读检查项目已保存的 HTML 和直接引用的本地 CSS。在 390、1280 宽度查横向溢出、缺图像说明、未命名按钮和表单控件。不运行脚本。续查用 offset=nextOffset，修改前仍须 read_file。',
  parameters: {
    type: 'object',
    properties: { path: { type: 'string' }, offset: { type: 'integer', minimum: 0 } },
    required: ['path'],
    additionalProperties: false,
  },
}

export const sizes = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const
export const maxHTML = 320 * 1024
export const maxCSS = 480 * 1024
export const maxSheets = 12
export const maxElements = 4000
export const maxRows = 12
export const maxChars = 3300
export type View = (typeof sizes)[number]
export type Location = {
  tag: string
  line: number
  column: number
  length: number
  inline?: [number, number]
}
export type Hint = { node: number; owner: number; property: string; selector: string }
export type StyleRequest = {
  texts: string[]
  queries: { sheet: number; property: string; selector: string }[]
}
export const properties = ['min-width', 'min-inline-size', 'width', 'inline-size', 'white-space']
type Attributes = [string, string][]
export type Block = { tag: string; index: number; attrs: Attributes; children: (Block | string)[] }
export type Sheet = { href?: string; text?: string; media?: string; from?: number }
export type Projection = {
  html: Attributes
  body: Attributes
  children: (Block | string)[]
  styles: Sheet[]
  positions: Location[]
  scripts: number
  media: number
  partial: boolean
  content: boolean
}
export type LayoutInput = Pick<Projection, 'html' | 'body' | 'children'> & {
  styles: { text: string; media?: string }[]
}
export function pagePath(raw: unknown) {
  if (typeof raw !== 'string' || !/\.(?:html|htm)$/i.test(raw) || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(raw))
    throw Error('请指定当前项目中已保存的 .html 或 .htm 相对路径。')
  return relativeName(raw.replace(/^\.[\\/]/, ''))
}
export function request(raw: Record<string, unknown>) {
  const { path, offset = 0 } = raw
  if (Object.keys(raw).some((k) => k !== 'path' && k !== 'offset'))
    throw Error('只接受保存版 HTML 的相对路径和续查位置。')
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset >= 162)
    throw Error('请用结果中的 nextOffset 续查。')
  return { path: pagePath(path), offset }
}
