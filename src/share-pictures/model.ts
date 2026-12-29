/** The editor receives only visible message text. No profile, attachments,
 * hidden reasoning, tool logs, project data or model configuration. */
export type Item = { id: string; role: 'user' | 'assistant'; text: string; partial: boolean }
export type Excerpt = { role: Item['role']; text: string; partial: boolean; edited: boolean }
export type Paper = 'jade' | 'linen' | 'night'
export type Shape = 'scroll' | 'pages' | 'story'
export type LinkStyle = 'omit' | 'domain' | 'path'
export type Style = {
  title: string
  paper: Paper
  shape: Shape
  large: boolean
  roles: boolean
  links: LinkStyle
  words: string
}
export type Content = {
  title: string
  rows: Excerpt[]
  masks: number
  links: number
  edits: number
  images: number
}
export const initialStyle: Style = {
  title: '',
  paper: 'jade',
  shape: 'scroll',
  large: false,
  roles: true,
  links: 'omit',
  words: '',
}
export const paperNames: Record<Paper, string> = { jade: '墨青', linen: '书笺', night: '夜读' }
export const linkLabels: Record<LinkStyle, string> = {
  omit: '隐藏网址',
  domain: '仅保留域名',
  path: '保留公开路径',
}
export const maxItems = 50
export const maxCharacters = 60000
export const maxEditable = 250000
export const maxWords = 60
export const mask = '〔已遮盖〕'
export const noImage = '〔图片略〕'
export const noUrl = '〔网址略〕'
export const width = 1080
export const heights: Record<Shape, number> = { scroll: 7200, pages: 1440, story: 1920 }
export const maxPages = 125
export type Cover = { page: number; x: number; y: number; w: number; h: number }
