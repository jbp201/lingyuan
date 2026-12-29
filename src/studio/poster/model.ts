import { uid, type Figure } from '../model'
import type { DataLayout } from '../slides/data'

export const pt = 72 / 25.4
export const limits = {
  blocks: 24,
  title: 260,
  subtitle: 380,
  venue: 140,
  byline: 260,
  lead: 640,
  footer: 2400,
  qr: 440,
  heading: 220,
  body: 12000,
  caption: 1600,
  origin: 260,
}
export const themes = {
  coast: {
    name: '深海',
    dark: '#102D42',
    brand: '#086960',
    light: '#DDF2ED',
    glow: '#85E3C8',
    ink: '#16334A',
    muted: '#415D6B',
    rule: '#B8D2D4',
    series: ['#0A796E', '#DC673D', '#344E94', '#916424'],
  },
  iris: {
    name: '蓝调',
    dark: '#182958',
    brand: '#3947AA',
    light: '#E8EEFF',
    glow: '#ACC8FF',
    ink: '#19284B',
    muted: '#445675',
    rule: '#BBCBE8',
    series: ['#424DB3', '#0F8276', '#C46036', '#972C60'],
  },
  pine: {
    name: '青松',
    dark: '#18392F',
    brand: '#386536',
    light: '#E9F1DE',
    glow: '#C7DE73',
    ink: '#173529',
    muted: '#435F4F',
    rule: '#C1D2B5',
    series: ['#326F48', '#CF6F22', '#395C99', '#8C4780'],
  },
  russet: {
    name: '绛红',
    dark: '#582436',
    brand: '#A23736',
    light: '#F8E9DE',
    glow: '#FFC089',
    ink: '#392330',
    muted: '#6B4A50',
    rule: '#E0C4BB',
    series: ['#AC3937', '#316E70', '#98702F', '#494A92'],
  },
}
export type ThemeName = keyof typeof themes
export type Palette = (typeof themes)[ThemeName]
export const labels = {
  text: '正文',
  steps: '流程',
  image: '图片',
  table: '表格',
  columns: '柱状图',
  bars: '条形图',
  line: '折线图',
}
export type Format = 'A0' | 'A1'
export type Direction = 'portrait' | 'landscape'
export type Columns = 'auto' | '2' | '3' | '4'
export type BlockType = keyof typeof labels
export type Depth = 'small' | 'medium' | 'large'
export interface Block {
  id: string
  kind: BlockType
  heading: string
  body: string
  caption: string
  origin: string
  referenceSection?: boolean
  image?: Figure
  placement: 'flow' | 'next' | 'full'
  depth: Depth
  imageWidth: number
  emphasis: boolean
  scale: 'small' | 'normal' | 'large'
}

export interface Poster {
  format: Format
  direction: Direction
  columns: Columns
  theme: ThemeName
  masthead: 'banner' | 'plain'
  numbered: boolean
  ornament: boolean
  /** Base point size for A1. A0 preserves the same visual proportions. */
  size: number
  titleSize: number
  title: string
  subtitle: string
  venue: string
  byline: string
  lead: string
  footer: string
  qr: string
  badge?: Figure
  blocks: Block[]
  demo: boolean
}
export const isData = (kind: BlockType): kind is DataLayout =>
  ['table', 'columns', 'line', 'bars'].includes(kind)
export function block(kind: BlockType, fields: Partial<Block> = {}): Block {
  return {
    id: uid(),
    kind,
    heading: '',
    body: '',
    caption: '',
    origin: '',
    placement: 'flow',
    depth: 'medium',
    imageWidth: 100,
    emphasis: false,
    scale: 'normal',
    ...fields,
  }
}
export function blank(title: string, style?: Poster): Poster {
  return {
    format: style?.format ?? 'A1',
    direction: style?.direction ?? 'portrait',
    columns: style?.columns ?? 'auto',
    theme: style?.theme ?? 'coast',
    masthead: style?.masthead ?? 'banner',
    numbered: style?.numbered ?? true,
    ornament: style?.ornament ?? true,
    size: style?.size ?? 28,
    titleSize: style?.titleSize ?? 70,
    title: title.length <= limits.title ? title : '',
    subtitle: '',
    byline: '',
    venue: '',
    lead: '',
    footer: '',
    qr: '',
    blocks: [],
    demo: false,
  }
}
export function sizeOf(poster: Poster) {
  const wide = poster.direction === 'landscape'
  const [short, long] = poster.format === 'A0' ? [841, 1189] : [594, 841]
  const width = wide ? long : short,
    height = wide ? short : long
  const scale = short / 594
  const columns = poster.columns === 'auto' ? (wide ? 3 : 2) : Number(poster.columns)
  return { width, height, w: width * pt, h: height * pt, scale, columns, body: poster.size * scale }
}
export const pageName = (poster: Poster) => {
  const { width, height } = sizeOf(poster)
  return `${poster.format} ${poster.direction === 'portrait' ? '竖版' : '横版'} · ${width} × ${height} mm`
}
export const numberOf = (i: number) => String(i + 1).padStart(2, '0')

/** Keep a trailing, full-width reference section after material added in later batches. */
export function appendBlocks(before: Block[], items: Block[]) {
  const tail = (b: Block) => b.kind === 'text' && b.placement === 'full' && b.referenceSection
  let at = before.length
  while (at && tail(before[at - 1])) at--
  return [
    ...before.slice(0, at),
    ...items.filter((b) => !tail(b)),
    ...before.slice(at),
    ...items.filter(tail),
  ]
}

/** Every figure below is made up solely for local typesetting practice. */
export function example(): Poster {
  return {
    ...blank('一天中，阅览区何时最繁忙？'),
    demo: true,
    size: 30,
    venue: '校园空间观察    /    阅读环境与设施',
    byline: '图书馆空间设计课  ·  方法练习  01',
    lead: '模拟记录中，两个阅览区同时在下午两点达到峰值。靠窗区有 30 个座位在用，内侧区有 24 个，合计占 72 个座位的四分之三。',
    footer:
      '演练说明　全部数值为教学构造。座位使用率取在用数与该区座位数的比值，按最接近的整数百分比显示。',
    blocks: [
      block('text', {
        heading: '观察问题',
        body: '如果只统计一整天借阅了多少本书，就很难知道何时需要增加座位。本例按时段和区域拆开，比较同一层楼里靠窗和内侧两排座位的使用情况。',
      }),
      block('steps', {
        heading: '记录方法',
        body: '划分区域\n定时计数\n交叉核对',
        caption:
          '两区各设 36 座。每两小时计数一次，两位观察者分别记录后对照。如果记录不一致，回到对应区域重数。',
      }),
      block('text', {
        heading: '计数前先统一口径',
        emphasis: true,
        body: '“空位”指观测时未见读者就座。仅有物品的座位也计入空位，因此空位数无法直接代表可供新读者使用的座位数。',
      }),
      block('line', {
        heading: '在用座位随时段变化',
        body: '时刻\t靠窗区\t内侧区\n08 时\t6\t4\n10 时\t21\t14\n12 时\t12\t9\n14 时\t30\t24\n16 时\t27\t18\n18 时\t15\t11',
        caption: '图 1　六个观测时刻的在用座位数，单位为座。连线仅用于显示变化方向。',
      }),
      block('table', {
        heading: '峰值时段的记录',
        body: '区域\t在用\t空位\t使用率\n靠窗区\t30\t6\t83%\n内侧区\t24\t12\t67%\n全层\t54\t18\t75%',
        caption: '表 1　14 时的模拟记录。总使用率用两个区域的在用座位总数除以 72。',
      }),
      block('bars', {
        heading: '全层座位使用率',
        body: '时刻\t使用率\n08 时\t14%\n10 时\t49%\n12 时\t29%\n14 时\t75%\n16 时\t63%\n18 时\t36%',
        caption: '图 2　午间使用率较上午十点低约 20 个百分点。',
      }),
      block('text', {
        heading: '下一步如何验证',
        emphasis: true,
        body: '在真实调研中，可用相同口径重复记录多个工作日和休息日，分开比较考试周与其他时段。\n这里的六个时点只演示统计方法，无法说明读者为何偏好某一区域。可再记录采光、插座距离和通道噪声，听取读者对选座的解释。',
      }),
    ],
  }
}
