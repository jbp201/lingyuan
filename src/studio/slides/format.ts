import type { Slide, SlideLayout, SlideTheme } from '../model'
import { collections } from './themes/catalog'

export const themes: Record<
  SlideTheme,
  { label: string; base: string; ink: string; brand: string; soft: string; accent: string }
> = {
  campus: {
    label: '学院蓝',
    base: '#FBFAF6',
    ink: '#182A41',
    brand: '#173F63',
    soft: '#E3EBEF',
    accent: '#B74A32',
  },
  business: {
    label: '深墨绿',
    base: '#F7F9F6',
    ink: '#132E2B',
    brand: '#005B4B',
    soft: '#DDECE4',
    accent: '#B3DB4B',
  },
  iris: {
    label: '风信子',
    base: '#FCFBFF',
    ink: '#22203D',
    brand: '#5644CB',
    soft: '#E8E5FF',
    accent: '#E29334',
  },
  ocean: {
    label: '群青',
    base: '#F9FCFF',
    ink: '#142A49',
    brand: '#1657B8',
    soft: '#DCEAFF',
    accent: '#27A8BA',
  },
  forest: {
    label: '杉林',
    base: '#FAFCF6',
    ink: '#17332B',
    brand: '#216A52',
    soft: '#DFEEDC',
    accent: '#D6A142',
  },
  night: {
    label: '夜幕',
    base: '#161E35',
    ink: '#EEF3FF',
    brand: '#ABBCFE',
    soft: '#273552',
    accent: '#56D7CA',
  },
  ...collections,
}

export const layouts: Record<SlideLayout, string> = {
  cover: '封面',
  bullets: '要点',
  compare: '双栏对照',
  quote: '引语',
  steps: '流程步骤',
  metrics: '关键指标',
  bars: '条形图',
  columns: '柱状图',
  line: '折线图',
  table: '数据表',
  image: '图文',
  equation: '公式与说明',
  section: '章节页',
  closing: '结论与展望',
}
export const emptySlide = (): Slide => ({ title: '', body: '', layout: 'bullets', notes: '' })
export const plainLine = (line: string) =>
  line
    .trim()
    .replace(/^[#>\s]+|^(?:[-*+•]\s+|\d+[.)、](?!\d)\s*)/, '')
    .replace(/\*\*([^*]+)\*\*|`([^`]+)`/g, (_raw, strong, code) => strong || code)
export const bodyLines = (body: string) => body.split('\n').map(plainLine).filter(Boolean)

export function barSeries(text: string) {
  const values = bodyLines(text).flatMap((line) => {
    const match = line.match(/^(.+?)[\s:：,，|]\s*([+-]?\d+(?:\.\d+)?)\s*(%?)$/)
    return match ? [{ name: match[1].trim(), value: Number(match[2]), unit: match[3] }] : []
  })
  const max = Math.max(1, ...values.map((item) => Math.abs(item.value)))
  return values.map((item) => ({ ...item, ratio: Math.abs(item.value) / max }))
}
