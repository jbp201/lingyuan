import type {
  CitationStyle,
  Paper,
  PaperLayout,
  ThesisAnchor,
  ThesisHeading,
  ThesisLayout,
  ThesisRules,
} from '../../model'

export type Format = Pick<PaperLayout, 'font' | 'points' | 'margins' | 'cover' | 'contents'> &
  Pick<Paper, 'lineSpacing' | 'pageNumbers' | 'indent' | 'citationStyle'> & { rules: ThesisRules }
export const headFonts = ['黑体', '宋体', '仿宋', '楷体', '微软雅黑'] as const
export const bodyFonts = ['宋体', '仿宋', '楷体', '微软雅黑'] as const
export const westernFonts = ['Times New Roman', 'Arial', 'Calibri'] as const
export const sizes = [
  [9, '小五'],
  [10.5, '五号'],
  [12, '小四'],
  [14, '四号'],
  [15, '小三'],
  [16, '三号'],
  [18, '小二'],
  [22, '二号'],
  [24, '小一'],
  [26, '一号'],
] as const
export function newRules(): ThesisRules {
  return {
    frontNumbers: 'upperRoman',
    mainStart: 1,
    footer: 'center',
    header: 'title',
    contentsAt: 'after',
    depth: 3,
    includeFront: true,
    omitCoverTitle: false,
    newChapter: true,
    numbering: 'keep',
    preserveHeadingText: false,
    headings: [
      { font: '黑体', points: 16, bold: true, align: 'center', before: 18, after: 12 },
      { font: '黑体', points: 14, bold: true, align: 'left', before: 12, after: 6 },
      { font: '宋体', points: 12, bold: true, align: 'left', before: 6, after: 6 },
    ],
    western: 'Times New Roman',
    bodyBefore: 0,
    bodyAfter: 0,
    table: 'three',
    captions: 'keep',
    captionPoints: 10.5,
  }
}
export function standardMargins(choice: Format['margins']): NonNullable<ThesisRules['margins']> {
  const uniform = choice === 'compact' ? 1.7 : 2.5
  return {
    top: uniform,
    bottom: uniform,
    left: choice === 'binding' ? 3 : uniform,
    right: uniform,
    header: 1.5,
    footer: 1.5,
  }
}

function keys(object: unknown, allowed: string[]) {
  return (
    !!object &&
    typeof object === 'object' &&
    !Array.isArray(object) &&
    Object.keys(object).every((k) => allowed.includes(k))
  )
}
function number(value: number, min: number, max: number) {
  return Number.isFinite(value) && value >= min && value <= max
}
function points(value: number) {
  return number(value, 8, 36) && Number.isInteger(value * 2)
}
function validHeading(h: ThesisHeading) {
  return (
    keys(h, ['font', 'points', 'bold', 'align', 'before', 'after']) &&
    headFonts.includes(h.font) &&
    points(h.points) &&
    typeof h.bold === 'boolean' &&
    ['left', 'center'].includes(h.align) &&
    number(h.before, 0, 72) &&
    number(h.after, 0, 72)
  )
}
export function validRules(rule: ThesisRules) {
  if (
    !keys(rule, [
      'frontNumbers',
      'mainStart',
      'footer',
      'header',
      'contentsAt',
      'depth',
      'includeFront',
      'omitCoverTitle',
      'newChapter',
      'numbering',
      'preserveHeadingText',
      'headings',
      'western',
      'fixedLine',
      'margins',
      'bodyBefore',
      'bodyAfter',
      'table',
      'captions',
      'captionPoints',
    ])
  )
    return false
  const m = rule.margins
  return (
    (m === undefined ||
      (keys(m, ['top', 'bottom', 'left', 'right', 'header', 'footer']) &&
        [m.top, m.bottom, m.left, m.right].every((v) => number(v, 0.5, 8)) &&
        number(m.header, 0, m.top) &&
        number(m.footer, 0, m.bottom))) &&
    ['upperRoman', 'lowerRoman', 'decimal', 'none'].includes(rule.frontNumbers) &&
    number(rule.mainStart, 1, 9999) &&
    Number.isInteger(rule.mainStart) &&
    ['center', 'right'].includes(rule.footer) &&
    ['none', 'title', 'authorTitle', 'chapter'].includes(rule.header) &&
    ['before', 'after'].includes(rule.contentsAt) &&
    [1, 2, 3].includes(rule.depth) &&
    typeof rule.includeFront === 'boolean' &&
    typeof rule.omitCoverTitle === 'boolean' &&
    typeof rule.newChapter === 'boolean' &&
    (rule.header !== 'chapter' || rule.newChapter) &&
    ['keep', 'decimal', 'chapter'].includes(rule.numbering) &&
    typeof rule.preserveHeadingText === 'boolean' &&
    Array.isArray(rule.headings) &&
    rule.headings.length === 3 &&
    rule.headings.every(validHeading) &&
    westernFonts.includes(rule.western) &&
    (rule.fixedLine === undefined || number(rule.fixedLine, 8, 80)) &&
    number(rule.bodyBefore, 0, 72) &&
    number(rule.bodyAfter, 0, 72) &&
    ['grid', 'three'].includes(rule.table) &&
    ['keep', 'continuous', 'chapter'].includes(rule.captions) &&
    points(rule.captionPoints)
  )
}
function validAnchor(value?: ThesisAnchor) {
  return (
    value === undefined ||
    (keys(value, ['title', 'line', 'occurrence', 'count']) &&
      typeof value.title === 'string' &&
      !!value.title.trim() &&
      [value.line, value.occurrence, value.count].every((n) => Number.isSafeInteger(n) && n > 0) &&
      value.occurrence <= value.count)
  )
}
export function validThesis(value: unknown): value is ThesisLayout {
  const item = value as ThesisLayout
  return (
    keys(item, ['version', 'start', 'end', 'rules']) &&
    item.version === 1 &&
    validRules(item.rules) &&
    validAnchor(item.start) &&
    validAnchor(item.end)
  )
}

const styles: CitationStyle[] = ['gb', 'apa', 'ieee']
/** Only these fields may be stored or loaded as a reusable local profile. */
export function validFormat(value: unknown): value is Format {
  const layout = value as Format
  return (
    keys(layout, [
      'font',
      'points',
      'margins',
      'cover',
      'contents',
      'lineSpacing',
      'pageNumbers',
      'indent',
      'citationStyle',
      'rules',
    ]) &&
    bodyFonts.includes(layout.font) &&
    points(layout.points) &&
    layout.points <= 30 &&
    ['normal', 'binding', 'compact'].includes(layout.margins) &&
    [layout.cover, layout.contents, layout.pageNumbers, layout.indent].every(
      (v) => typeof v === 'boolean',
    ) &&
    number(layout.lineSpacing, 0.8, 4) &&
    styles.includes(layout.citationStyle) &&
    validRules(layout.rules)
  )
}
export function problemOf(input: Format) {
  const { rules } = input
  if (validFormat(input)) return ''
  const m = rules.margins
  if (m) {
    if (![m.left, m.right, m.top, m.bottom].every((n) => number(n, 0.5, 8)))
      return '页边距请填写 0.5 到 8 厘米之间的数值。'
    if (!number(m.header, 0, m.top) || !number(m.footer, 0, m.bottom))
      return '页眉和页脚距边界须分别在上、下页边距以内。'
  }
  if (!Number.isInteger(rules.mainStart) || !number(rules.mainStart, 1, 9999))
    return '正文起始页码须为 1 到 9999 的整数。'
  if (!rules.headings.every(validHeading)) return '标题字号须为 8 到 36 磅，段前与段后间距须为 0 到 72 磅。'
  if (!number(rules.bodyBefore, 0, 72) || !number(rules.bodyAfter, 0, 72))
    return '正文段前、段后间距须为 0 到 72 磅。'
  if (rules.fixedLine !== undefined && !number(rules.fixedLine, 8, 80))
    return '固定行距请填写 8 到 80 磅之间的数值。'
  return '请核对字号、行距和其他格式选项。'
}
