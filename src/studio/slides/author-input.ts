import { withoutFence, type Slide, type SlideLayout, type SlideTheme } from '../model'
import { isFigure } from '../media'
import { gridText, isData, readGrid, type Grid } from './data'
import { layouts, plainLine, themes } from './format'
import { fencedRows, pipeBlock, tableStartsAt } from './markdown-grid'

export interface Draft extends Omit<Slide, 'layout'> {
  layout?: SlideLayout
  grid?: Grid
  directions?: string
}
export interface Brief {
  title?: string
  theme?: SlideTheme
  pages: Draft[]
  cover?: boolean
}
type Fields = Record<string, unknown>
const fields = (value: unknown): Fields | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined
const rawText = (value: unknown): string => {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value !== 'string') return ''
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '')
    .trim()
}
const inline = (value: unknown) =>
  rawText(value).replace(/\*\*([^*\n]+)\*\*|`([^`\n]+)`/g, (_, strong, code) => strong || code)
const pick = (obj: Fields, ...keys: string[]) => {
  for (const key of keys)
    if (Object.hasOwn(obj, key) && obj[key] != null && obj[key] !== '') return obj[key]
}
const label = (obj: Fields, ...keys: string[]) => inline(pick(obj, ...keys))
const aliases: Record<string, SlideLayout> = {
  title: 'cover',
  intro: 'cover',
  titlepage: 'cover',
  标题页: 'cover',
  首页: 'cover',
  text: 'bullets',
  content: 'bullets',
  list: 'bullets',
  body: 'bullets',
  agenda: 'bullets',
  正文: 'bullets',
  目录: 'bullets',
  comparison: 'compare',
  vs: 'compare',
  twocolumn: 'compare',
  对比: 'compare',
  对照: 'compare',
  双栏: 'compare',
  statement: 'quote',
  quotation: 'quote',
  highlight: 'quote',
  金句: 'quote',
  观点: 'quote',
  timeline: 'steps',
  process: 'steps',
  flow: 'steps',
  workflow: 'steps',
  阶段: 'steps',
  流程: 'steps',
  步骤: 'steps',
  时间轴: 'steps',
  kpi: 'metrics',
  stats: 'metrics',
  numbers: 'metrics',
  指标: 'metrics',
  数字: 'metrics',
  数据概览: 'metrics',
  barchart: 'bars',
  bar: 'bars',
  横条图: 'bars',
  条形: 'bars',
  柱状: 'columns',
  column: 'columns',
  columnchart: 'columns',
  linechart: 'line',
  趋势图: 'line',
  折线: 'line',
  grid: 'table',
  表格: 'table',
  photo: 'image',
  picture: 'image',
  配图: 'image',
  图文页: 'image',
  formula: 'equation',
  公式: 'equation',
  chapter: 'section',
  divider: 'section',
  章节: 'section',
  过渡页: 'section',
  end: 'closing',
  conclusion: 'closing',
  summary: 'closing',
  封底: 'closing',
  结论: 'closing',
  总结: 'closing',
  结束页: 'closing',
}
export function layoutName(value: unknown): SlideLayout | undefined {
  const name = rawText(value)
    .toLowerCase()
    .replace(/[\s_-]/g, '')
  if (Object.hasOwn(layouts, name)) return name as SlideLayout
  if (Object.hasOwn(aliases, name)) return aliases[name]
  return (Object.keys(layouts) as SlideLayout[]).find((k) => layouts[k] === name)
}
export function themeName(value: unknown): SlideTheme | undefined {
  const name = rawText(value).toLowerCase()
  if (Object.hasOwn(themes, name)) return name as SlideTheme
  return (Object.keys(themes) as SlideTheme[]).find((k) => themes[k].label === name)
}
function build(value: unknown): Slide['build'] {
  const name = rawText(value)
  if (['each', '逐条', '逐项', '逐项出现'].includes(name)) return 'each'
  if (['pairs', '成对', '每次两项'].includes(name)) return 'pairs'
}
function item(value: unknown): string {
  const row = fields(value)
  if (!row) return inline(value)
  const heading = label(row, 'label', 'title', 'name', 'heading', 'step', 'term', '名称', '标题')
  const measure = label(row, 'value', 'number', '数值')
  const detail = label(
    row,
    'detail',
    'description',
    'text',
    'body',
    'content',
    'note',
    'explanation',
    '说明',
  )
  const children = pick(row, 'bullets', 'items', 'details', 'points')
  const description =
    detail || (Array.isArray(children) ? children.map(inline).filter(Boolean).join('　') : '')
  const parts = [heading, measure].filter(Boolean).join('：')
  return [parts, description].filter(Boolean).join('｜')
}
function prose(value: unknown): string {
  if (!Array.isArray(value)) return item(value)
  return value
    .map((v) => (Array.isArray(v) ? v.map(item).filter(Boolean).join('｜') : item(v)))
    .filter(Boolean)
    .join('\n')
}
const column = (value: unknown): string => {
  const row = fields(value)
  if (!row) return prose(value)
  return [
    label(row, 'title', 'heading', 'name', 'label', '标题'),
    prose(
      pick(
        row,
        'items',
        'bullets',
        'points',
        'lines',
        'body',
        'text',
        'content',
        'details',
        'description',
        '内容',
      ),
    ),
  ]
    .filter(Boolean)
    .join('\n')
}
function cell(value: unknown) {
  if (value == null) return ''
  if (typeof value === 'object') throw new Error('表格单元格请填写文字或数值。')
  return rawText(value)
}
function dataGrid(source: unknown, record: Fields): Grid | undefined {
  if (source == null) return
  const root = fields(source) ?? record
  const nested = fields(root.data)
  const spec = nested ? { ...root, ...nested } : root
  const labels = pick(spec, 'categories', 'labels', 'xAxis')
  let series = pick(spec, 'series', 'datasets')
  const direct = pick(spec, 'values', 'data')
  if (
    Array.isArray(labels) &&
    !series &&
    Array.isArray(direct) &&
    direct.every((v) => v == null || typeof v !== 'object')
  ) {
    series = [{ name: label(spec, 'name', 'seriesName', 'valueLabel', 'label') || '数值', values: direct }]
  }
  if (Array.isArray(labels) && Array.isArray(series)) {
    if (!labels.length || !series.length || labels.length > 1500 || series.length > 59)
      throw new Error('图表需要 1 至 1,500 个类别和至少一列数值，请按主题拆分大表。')
    const lines = series.map((s, i) => {
      const props = fields(s)
      const values = props ? pick(props, 'values', 'data') : s
      if (!Array.isArray(values) || values.length !== labels.length)
        throw new Error('第 ' + (i + 1) + ' 个系列的数值个数与类别数量不一致，请补全或明确留空。')
      const percentage = spec.percent === true || props?.percent === true
      return {
        name: props ? label(props, 'name', 'label', 'title') || '系列 ' + (i + 1) : '系列 ' + (i + 1),
        values: values.map((v) =>
          percentage && typeof v === 'number' ? String(Number((v * 100).toPrecision(14))) + '%' : cell(v),
        ),
      }
    })
    return {
      header: [label(spec, 'category', 'categoryLabel') || '类别', ...lines.map((l) => l.name)],
      rows: labels.map((v, i) => [cell(v), ...lines.map((s) => s.values[i])]),
    }
  }
  const rows =
    typeof source === 'string' || Array.isArray(source)
      ? source
      : pick(spec, 'rows', 'data', 'values', '表格')
  if (typeof rows === 'string') {
    try {
      return readGrid(rows)
    } catch {
      return
    }
  }
  if (!Array.isArray(rows) || !rows.length) return
  if (rows.length > 1501) throw new Error('表格行数过多，请按主题分开制作。')
  const heads = pick(spec, 'headers', 'header', 'columns', '列名') ?? pick(record, 'headers', 'header')
  let header = Array.isArray(heads) ? heads.map(cell) : undefined
  let matrix: string[][]
  if (rows.every(Array.isArray)) {
    matrix = rows.map((row) => row.map(cell))
    if (!header) header = matrix.shift()!
  } else if (rows.every((r) => fields(r))) {
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))]
    if (!header) {
      header = keys
      if (keys.length === 2 && ['name', 'label', 'category'].includes(keys[0]) && keys[1] === 'value')
        header = [label(spec, 'categoryLabel') || '类别', label(spec, 'valueLabel', 'seriesName') || '数值']
    }
    const order = header.length === keys.length && header.every((s) => keys.includes(s)) ? header : keys
    matrix = rows.map((row) => order.map((key) => cell(row[key])))
  } else return
  const width = Math.max(header.length, ...matrix.map((r) => r.length))
  if (width < 2 || !matrix.length) throw new Error('数据页至少需要两列、表头和一行记录。')
  if (width > 60 || matrix.length > 1500) throw new Error('单个数据集最多支持 60 列、1,500 行。')
  const fill = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? '')
  return { header: fill(header), rows: matrix.map(fill) }
}
function objectSlide(source: unknown, index: number): Draft {
  if (typeof source === 'string') {
    const body = rawText(source)
    const lines = body.split('\n')
    const block = pipeBlock(body)
    if (
      tableStartsAt(lines, 0) ||
      (block?.kind === 'table' && block.from === 0) ||
      /^(?:`{3,}|~{3,})/u.test(body)
    )
      return { title: '', body, notes: '' }
    return { title: plainLine(lines.shift() ?? ''), body: lines.join('\n'), notes: '' }
  }
  const row = fields(source)
  if (!row) throw new Error('第 ' + (index + 1) + ' 页缺少标题和内容。')
  const format = pick(row, 'layout', 'type', 'kind', '版式')
  const chart = fields(row.chart)
  let layout = layoutName(format) ?? layoutName(chart?.type ?? row.chartType ?? row.chart)
  const title = label(row, 'title', 'heading', 'headline', '标题')
  let subtitle = label(row, 'subtitle', 'subTitle', 'subheading', 'summary', '副标题')
  const notes = prose(
    pick(row, 'notes', 'speakerNotes', 'speaker_notes', 'script', '讲者备注', '备注', '讲稿'),
  )
  const kicker = label(row, 'kicker', 'section', 'chapter', 'eyebrow', '章节')
  const credit = prose(pick(row, 'source', 'sources', 'footnote', '来源'))
  const directions = Object.entries(row)
    .flatMap(([key, value]) => {
      const field = key.toLowerCase().replace(/[_ -]/g, '')
      if (
        !/^(?:visual|design|layout|image)(?:suggestions?|notes?|guidance|brief|prompts?|description|instructions?|direction)?$/.test(
          field,
        ) &&
        !/^(?:视觉|设计|配图|排版|布局)(?:说明|建议|提示|风格|描述)$/.test(key)
      )
        return []
      if (field === 'layout' || field === 'image') return []
      const text = prose(value)
      return text ? ['设计说明　' + text] : []
    })
    .join('\n')
  const image = isFigure(row.image) ? row.image : undefined
  const coverArt =
    row.coverArt === 'fit' || row.coverArt === 'split' || row.coverArt === 'backdrop'
      ? row.coverArt
      : undefined
  const side = fields(row.compare) ?? fields(row.comparison) ?? row
  const duo =
    layout === 'compare' && Array.isArray(side.columns) && side.columns.length === 2 ? side.columns : []
  const left = [
    label(side, 'leftTitle', 'leftHeading'),
    column(pick(side, 'left', 'before', '左栏') ?? duo[0]),
  ]
    .filter(Boolean)
    .join('\n')
  const right = [
    label(side, 'rightTitle', 'rightHeading'),
    column(pick(side, 'right', 'after', '右栏') ?? duo[1]),
  ]
    .filter(Boolean)
    .join('\n')
  const text = pick(
    row,
    'body',
    'bullets',
    'points',
    'items',
    'lines',
    'content',
    'text',
    'paragraphs',
    '要点',
    '正文',
    '内容',
  )
  const matrixBody =
    Array.isArray(text) && text.length > 0 && text.every(Array.isArray) && layout && isData(layout)
  const literal = Array.isArray(text) && text.every((v) => typeof v === 'string') ? text.join('\n') : text
  let body = matrixBody
    ? ''
    : typeof literal === 'string' && /[|｜]/u.test(literal)
      ? rawText(literal)
      : prose(text)
  const table = pick(row, 'table', 'grid', '表格')
  const external = pick(row, 'data', 'rows', '数据') ?? (matrixBody ? text : undefined)
  const sourceData =
    table ??
    (chart
      ? {
          headers: row.headers ?? row.header,
          data: external,
          labels: row.labels,
          series: row.series,
          values: row.values,
          category: row.category,
          percent: row.percent,
          ...chart,
        }
      : (external ?? (row.series || row.labels ? row : undefined)))
  let grid: Grid | undefined
  if (left && right) {
    layout = 'compare'
    body = left + '\n\n' + right
  } else if (row.metrics != null || row.stats != null) {
    layout = 'metrics'
    const metrics = row.metrics ?? row.stats
    const list = fields(metrics)
    const cards =
      list && !pick(list, 'label', 'name', 'title', 'value')
        ? Object.entries(list).map(([label, value]) =>
            fields(value) ? { label, ...fields(value) } : { label, value },
          )
        : metrics
    body = prose(cards) || body
  } else if (row.steps != null || row.timeline != null) {
    layout = 'steps'
    body = prose(row.steps ?? row.timeline) || body
  } else if (row.quote != null) {
    layout = 'quote'
    body = prose(row.quote)
  } else if (row.equation || row.formula) {
    layout = 'equation'
    const formula = rawText(row.equation ?? row.formula)
    body = [formula.startsWith('$$') ? formula : '$$' + formula + '$$', body].filter(Boolean).join('\n')
  } else if (sourceData != null) {
    const data =
      typeof sourceData === 'string' || Array.isArray(sourceData)
        ? sourceData
        : pick(fields(sourceData) ?? {}, 'data', 'rows', 'values', '表格')
    const payload = Array.isArray(data) && data.every((v) => typeof v === 'string') ? data.join('\n') : data
    const pipe = typeof payload === 'string' && pipeBlock(payload)
    if (pipe) {
      const raw = rawText(payload)
      if (!body.includes(raw)) body = [body, raw].filter(Boolean).join('\n')
      if (table !== undefined && !image) layout = 'table'
    } else grid = dataGrid(sourceData, row)
    if (grid) {
      if (body && body !== gridText(grid)) subtitle = [subtitle, body].filter(Boolean).join('\n')
      body = gridText(grid)
      if (table !== undefined || format === 'table') layout = 'table'
      else if (layout && !isData(layout)) layout = undefined
    } else if (!body) {
      body = prose(external ?? sourceData)
      if (!body)
        throw new Error('第 ' + (index + 1) + ' 页未读到有效数据。请提供表头和记录，或类别与系列。')
    }
  }
  if (!title && !body && !subtitle && !image && !notes && !kicker && !credit)
    throw new Error('第 ' + (index + 1) + ' 页没有可用内容，请检查页面结构。')
  return {
    title,
    body,
    layout,
    notes,
    directions: directions || undefined,
    grid,
    image,
    coverArt,
    subtitle: subtitle || undefined,
    source: credit || undefined,
    kicker: kicker || undefined,
    theme: themeName(row.theme),
    build: build(row.build),
  }
}

const directive =
  /^\s*(?:>\s*)?(讲稿|备注|讲者备注|演讲者备注|演讲备注|演讲稿|notes?|speaker notes|章节|来源|副标题|主题|本页主题|版式|布局|呈现|kicker|source|subtitle|theme|layout|build)\s*[：:]\s*(.*)$/i
const pageLabel = /^(?:第\s*[一二三四五六七八九十百\d]+\s*[页张]|[Ss]lide\s*\d+)(?:\s*[:：、.．-]\s*|\s+|$)/
function markdown(value: string, generated: boolean): Brief {
  const clean = rawText(value)
  const blocks: string[][] = []
  let block: string[] = []
  const flush = () => {
    if (block.some((s) => s.trim())) blocks.push(block)
    block = []
  }
  const rows = clean.split('\n')
  const locked = fencedRows(rows)
  const explicit = rows.some((s, i) => !locked.has(i) && /^#{1,2}\s+\S/u.test(s))
  let inTable = false
  for (const [i, line] of rows.entries()) {
    if (locked.has(i)) {
      inTable = false
      block.push(line)
      continue
    }
    if (tableStartsAt(rows, i) || (inTable && /[|｜]/u.test(line) && !/^#{1,6}\s/u.test(line))) {
      inTable = true
      block.push(line)
      continue
    }
    if (line.trim()) inTable = false
    if (/^---+[ \t]*$/.test(line)) {
      flush()
      continue
    }
    const heading =
      /^#{1,2}\s+\S/.test(line) ||
      (!explicit && /^###\s+\S/.test(line)) ||
      pageLabel.test(line.replace(/^#{1,4}\s+/, ''))
    if (
      heading &&
      !(
        block.length === 1 &&
        pageLabel.test(block[0].trim()) &&
        !block[0].trim().replace(pageLabel, '').trim()
      )
    )
      flush()
    block.push(line)
  }
  flush()
  const result: Brief = { pages: [] }
  for (const group of blocks) {
    while (group.length && !group[0].trim()) group.shift()
    const header = group[0]?.trim() || ''
    const heading = /^#{1,6}\s+/.test(header) || pageLabel.test(header)
    const lead = pipeBlock(group.join('\n'))
    const startsWithGrid = tableStartsAt(group, 0) || (lead?.kind === 'table' && lead.from === 0)
    let title =
      !startsWithGrid && !/^(?:`{3,}|~{3,})/u.test(header) && (heading || !directive.test(header))
        ? plainLine(group.shift() || '')
            .replace(pageLabel, '')
            .trim()
        : ''
    if (heading && !title && !startsWithGrid) {
      while (group.length && !group[0].trim()) group.shift()
      if (
        group.length &&
        !directive.test(group[0]) &&
        !tableStartsAt(group, 0) &&
        !/^\s*(?:`{3,}|~{3,})/u.test(group[0])
      )
        title = plainLine(group.shift()!)
    }
    const draft: Draft = { title, body: '', notes: '' }
    const visible: string[] = [],
      notes: string[] = []
    let speaking = false
    let hasBody = false
    let quotedIntro = false
    let endedQuote = false
    const code = fencedRows(group)
    const form = pipeBlock(group.join('\n'))
    for (const [i, line] of group.entries()) {
      const cell = form?.kind === 'table' && i >= form.from && i < form.to
      // Some models put a quoted presenter note above the on-slide content.
      // An unquoted block after a blank line is the start of the visible copy.
      // Keep legacy editor notes (including multiple paragraphs) intact.
      if (quotedIntro) {
        if (!line.trim()) endedQuote = true
        else if (/^\s*>/.test(line)) endedQuote = false
        else if (cell || endedQuote || /^\s*(?:[-*•+]\s+|\d+[.)、]\s*|#{3,6}\s+|\|.+\|)/.test(line)) {
          speaking = false
          quotedIntro = false
        }
      }
      const hit = cell || code.has(i) ? null : line.match(directive)
      const key = hit?.[1].toLowerCase() ?? ''
      const content = hit?.[2]?.trim() ?? ''
      if (hit) {
        if (/备注|讲稿|演讲稿|notes?/.test(key)) {
          speaking = true
          quotedIntro = generated && /^\s*>/.test(line) && !!content && !hasBody
          endedQuote = false
          notes.push(content)
          continue
        }
        if (!speaking || line.trim().startsWith('>')) {
          if (key === '章节' || key === 'kicker') {
            draft.kicker = content
            continue
          }
          if (key === '来源' || key === 'source') {
            draft.source = content
            continue
          }
          if (key === '副标题' || key === 'subtitle') {
            draft.subtitle = content
            continue
          }
          if (key === '版式' || key === '布局' || key === 'layout') {
            const layout = layoutName(content)
            if (layout) {
              draft.layout = layout
              continue
            }
          }
          if (key === '主题' || key === 'theme' || key === '本页主题') {
            const selected = themeName(content)
            if (selected) {
              if (key === '本页主题') draft.theme = selected
              else result.theme = selected
              continue
            }
          }
          if (key === '呈现' || key === 'build') {
            draft.build = build(content)
            continue
          }
        }
      }
      if (speaking) notes.push(line.replace(/^\s*>\s?/, ''))
      else {
        visible.push(line)
        if (line.trim()) hasBody = true
      }
    }
    draft.notes = notes.join('\n').trim()
    draft.body = visible.join('\n').trim()
    if (!title && !draft.body && !draft.notes && !draft.subtitle) continue
    if (!draft.layout) {
      const prefixed = title.match(
        /^(?:【([^】]+)】|\[([^\]]+)\]|(封面|对照|双栏对照|步骤|指标|柱状图|条形图|折线图|表格|结尾|章节页|结论与展望)[：:])\s*(.+)$/,
      )
      const layout = layoutName(prefixed?.[1] ?? prefixed?.[2] ?? prefixed?.[3])
      if (prefixed && layout) {
        draft.layout = layout
        draft.title = prefixed[4].trim()
      }
    }
    result.pages.push(draft)
  }
  return result
}

/** A local conversion, not a code runner. No script, URL or model output is executed. */
export function readBrief(content: unknown, generated = false): Brief {
  if (typeof content === 'string') {
    const source = content.replace(/^\uFEFF/, '').trim()
    const text = withoutFence(source).trim()
    if (!text) return { pages: [] }
    if (
      /^(?:from\s+pptx\s+import|import\s+(?:pptx|pptxgenjs)\b|(?:let|var|const)\s+\w+\s*=\s*require\(['"]pptxgenjs|<!doctype\s+html)/i.test(
        text,
      ) ||
      (/^```(?:js|javascript|python[23]?|py|typescript|ts)\s*$/im.test(text) &&
        /\b(?:pptxgenjs|pptx\s+import\s+Presentation|import\s+pptx)\b/i.test(text) &&
        !/^#{1,2}\s+\S/m.test(text.replace(/```[\s\S]*?```/g, '')))
    )
      throw new Error('收到的是代码，无法直接生成演示。请使用逐页大纲或结构化幻灯片内容。')
    const language = source.match(/^```([\w+-]*)[ \t]*\r?\n/u)?.[1]
    if (language !== undefined && !/^(?:md|markdown|json|txt|text)?$/iu.test(language))
      return markdown(source, generated)
    if (language === '' && !/^#{1,3}\s+\S/m.test(text) && pipeBlock(text))
      return markdown(source, generated)
    if (/^[{[]/.test(text)) {
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        if (/^\{\s*"(?:title|slides|pages|theme)"\s*:/.test(text))
          throw new Error('演示结构不完整，请核对 JSON 或改用逐页大纲。')
      }
      if (Array.isArray(parsed) || fields(parsed)) return readBrief(parsed, generated)
    }
    return markdown(text, generated)
  }
  const obj = fields(content)
  const pages = Array.isArray(content)
    ? content
    : obj
      ? pick(obj, 'slides', 'pages', '幻灯片', '页面')
      : undefined
  if (!Array.isArray(pages)) {
    if (obj && ('title' in obj || 'body' in obj || '标题' in obj)) return { pages: [objectSlide(obj, 0)] }
    throw new Error('需要逐页大纲、页面数组或带 slides 的演示内容。')
  }
  if (pages.length > 300) throw new Error('每份演示最多 300 页，请拆分后再试。')
  return {
    title: obj ? label(obj, 'title', '标题') : undefined,
    theme: themeName(obj?.theme),
    cover: typeof obj?.cover === 'boolean' ? obj.cover : undefined,
    pages: pages.map(objectSlide),
  }
}
