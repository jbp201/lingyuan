import type { Deck, Slide, SlideLayout, SlideTheme } from '../model'
import { budget } from '../media'
import { readBrief, themeName, type Draft } from './author-input'
import { bodyLines, emptySlide, plainLine } from './format'
import { gridText, isData, readGrid, toChart, type Grid } from './data'
import { captions, pipeBlock, recoverable } from './markdown-grid'
import { chartType } from './arrange'
import { em, labelDetail, metric } from './typography'
import { assertDeck, paginate } from './paginate'
import { structure, sourceText, joinProse, looksLikeCover } from './brief-structure'
import { settlePages, type SourcePage } from './page-count'
import { recommendDesign } from './themes/recommend'
import { organiseGenerated } from './themes/generated'
import { chartPlan } from './requested-chart'

const themeFor = (value: string): SlideTheme => {
  if (
    /论文|学术|答辩|研究|课程|课题|学院|校园|讲座|科研|教学|图书馆|课堂|大一|新生|大学|学生|学习笔记|共享笔记/.test(
      value,
    )
  )
    return 'campus'
  if (/营销|季度|月度|经营|财务|运营|销售|商业|业务|预算|董事会/.test(value)) return 'business'
  if (/环保|自然|生态|植物|低碳|森林|绿色/.test(value)) return 'forest'
  if (/夜间|夜幕|星空|光影|天文/.test(value)) return 'night'
  if (/软件|研发|科技|算法|计算机|工程|技术|网络|产品/.test(value)) return 'ocean'
  return 'iris'
}
const tableLike = (value: string) => {
  const rows = value.split('\n').filter((s) => s.trim())
  return rows.length >= 2 && rows.every((line) => line.includes('\t'))
}
function derivedData(grid: Grid, title: string): SlideLayout {
  if (
    /明细|清单|表格|原始|记录表|逐项|对照表/.test(title) ||
    grid.rows.length < 2 ||
    grid.header.length > 5
  )
    return 'table'
  try {
    const info = toChart(grid, 'columns')
    if (info.labels.some((s) => em(s) > 16) || info.series.some((s) => em(s.name) > 22)) return 'table'
    return chartType(grid)
  } catch {
    return 'table'
  }
}

function choose(draft: Draft, first: boolean, last: boolean): SlideLayout {
  if (draft.layout) return draft.layout
  if (draft.grid) return derivedData(draft.grid, draft.title)
  if (/^\$\$[^\n]+\$\$/.test(draft.body)) return 'equation'
  const lines = bodyLines(draft.body)
  const heading = draft.title
  if (first && looksLikeCover(heading, draft.body)) return 'cover'
  if (draft.image) return 'image'
  if (last && /总结|结论|下一步|行动建议|展望|致谢|结束语|感谢聆听|答疑|Q\s*&\s*A/i.test(heading))
    return 'closing'
  if (!lines.length) return 'section'
  if (lines.length === 1 && (/^[“「『"]/.test(lines[0]) || /引言|引语|观点|关键结论/.test(heading)))
    return 'quote'
  if (lines.length > 1 && lines.length <= 8) {
    const parts = lines.map(metric)
    if (
      /对比|对照|比较|区别|差异|预期与实际|前后|利弊|优缺点|\bvs\.?\b/i.test(heading) &&
      !lines.every((l) => l.includes('\t'))
    )
      return 'compare'
    if (
      parts.every((p) => p.label && /[\d%％]/.test(p.value)) &&
      (parts.some((p) => p.detail) ||
        /指标|数说|概览|概况|关键数字|数据速览/.test(heading) ||
        parts.some((p) => !/^[+\-−]?[.,\d]+\s*[%％]?$/.test(p.value)))
    )
      return 'metrics'
    if (
      /流程|步骤|阶段|路径|时间线|时间轴|日程|路线图|工作计划|执行计划|实施计划|推进计划|如何实施|操作顺序/.test(
        heading,
      ) ||
      draft.body
        .split('\n')
        .filter((s) => s.trim())
        .every((s) => /^\s*\d{1,2}[.)、]\s*\D/.test(s))
    )
      return 'steps'
    try {
      const chart = readGrid(lines.join('\n'), true)
      toChart(chart, 'bars')
      // Do not mistake simple comma-delimited sentences for a data set.
      if (chart.rows.length === lines.length && chart.header.length === 2) return 'bars'
    } catch {
      /* Ordinary text stays text, including incomplete figures. */
    }
    if (lines.every((v) => labelDetail(v).detail)) return 'steps'
  }
  return 'bullets'
}
function normalize(
  draft: Draft,
  first: boolean,
  last: boolean,
): { slide: Slide; grid?: Grid; tableIssue?: string } {
  let { grid } = draft
  let body = draft.body
  if (!draft.layout || draft.layout === 'equation') {
    const math = body.match(/^\s*\$\$\s*\n([\s\S]*?)\n\s*\$\$[ \t]*(?:\n|$)([\s\S]*)$/)
    if (math)
      body =
        '$$' +
        math[1].trim().replace(/\s*\n\s*/g, ' ') +
        '$$' +
        (math[2].trim() ? '\n' + math[2].trim() : '')
  }
  let tableIssue: string | undefined
  const block = grid ? undefined : pipeBlock(body)
  if (
    block?.kind === 'table' &&
    !draft.image &&
    (recoverable(draft) || (draft.layout && isData(draft.layout)))
  ) {
    grid = block.grid
    const meta = captions(draft, block)
    draft.subtitle = meta.subtitle
    draft.source = meta.source
    if (!draft.layout || !isData(draft.layout)) draft.layout = 'table'
  } else if (block) {
    if (block.kind !== 'code')
      tableIssue = block.kind === 'problem' ? block.reason : '当前页还需保留图片或指定版式。'
    // Never pass a malformed table or a code sample through the generic
    // chart/step heuristic, which treats a vertical bar as a point label.
    if (!draft.layout || isData(draft.layout) || recoverable(draft))
      draft.layout = draft.image ? 'image' : 'bullets'
  } else if (!grid && tableLike(body)) {
    try {
      grid = readGrid(body)
      draft.layout ??= 'table'
    } catch {
      /* Plain tabbed text may be unrelated to a table. */
    }
  }
  if (grid && (!draft.layout || isData(draft.layout))) body = gridText(grid)
  let layout = choose({ ...draft, body, grid }, first, last)
  if (isData(layout)) {
    try {
      grid ??= readGrid(body, layout !== 'table')
      if (layout !== 'table' && grid.header.length <= 5) toChart(grid, layout)
    } catch {
      if (grid) layout = 'table'
      else layout = 'bullets'
    }
  }
  if (layout === 'image' && !draft.image) layout = 'bullets'
  if (layout !== 'equation' && !isData(layout) && !block) {
    const lines = body.replace(/\r\n?/g, '\n').split('\n')
    body = lines
      .map(plainLine)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }
  if (layout === 'compare' && bodyLines(body).length < 2) layout = 'bullets'
  const { title, subtitle, notes, source, kicker, build, image, theme, coverArt } = draft
  return {
    slide: { title, subtitle, body, notes, source, kicker, build, image, theme, layout, coverArt },
    grid,
    tableIssue,
  }
}

export interface ComposeOptions {
  theme?: SlideTheme
  pageCount?: number
  generated?: boolean
  styleHint?: string
}
export interface Composition {
  deck: Deck
  notices: string[]
  condensedPages: number[]
}

/** Short generated outlines often omit layout hints. Respect explicit layouts,
 * tables and supplied images, and keep all on-slide copy editable. */
function placeGenerated(draft: Draft, first: boolean, last: boolean) {
  if (draft.layout || draft.grid || draft.image || /[|\t]|\$\$/.test(draft.body)) return
  const lines = bodyLines(draft.body)
  if (lines.length < 2 || lines.length > 6 || lines.some((line) => em(line) > 42)) return
  if (
    first &&
    !draft.subtitle &&
    lines.length === 3 &&
    em(draft.body) < 66 &&
    !/数字|指标|分析|统计|对比|流程|步骤/.test(draft.title) &&
    !lines.some((line) => /\d\s*[%％]|[：:]\s*\d/.test(line))
  ) {
    draft.layout = 'cover'
    draft.subtitle = lines[0]
    draft.body = lines.slice(1).join('\n')
  } else if (last && /邀请|欢迎加入|来吧|一起行动|加入我们|结语|报名|\bjoin us\b/i.test(draft.title)) {
    draft.layout = 'closing'
  } else if (
    /如何参与|怎样参与|参与方式|怎么加入|如何加入|报名方式|如何开始|新手上路|参与指南|\bhow to join\b/i.test(
      draft.title,
    )
  ) {
    draft.layout = 'steps'
  }
}

/** A caller delivering a file can give the reader a precise page count and
 * distinguish a verbatim layout from an outline with full notes attached. */
export function composePresentation(
  title: string,
  content: unknown,
  options: ComposeOptions = {},
): Composition {
  const brief = readBrief(content, options.generated)
  if (brief.pages.length > 300) throw new Error('每份演示最多 300 页，请拆分后再试。')
  if (options.pageCount && brief.pages.length > options.pageCount)
    brief.pages = joinProse(brief.pages).pages
  const name = brief.title?.trim() || title.trim()
  const subject = [
    name,
    ...brief.pages.slice(0, 4).map((s) => s.title),
    brief.pages[0]?.subtitle,
    brief.pages[0]?.body.slice(0, 80),
  ].join(' ')
  const palette =
    themeName(options.theme) ??
    (options.styleHint === undefined && !options.generated
      ? (brief.theme ?? themeFor(subject))
      : recommendDesign(options.styleHint ?? '', subject, brief.theme))
  const groups: SourcePage[] = []
  const lead = brief.pages[0]
  const authoredCover =
    lead?.layout === 'cover' ||
    (!lead?.layout && lead?.title === name && !lead.grid && looksLikeCover(lead.title, lead.body))
  if (!lead || (brief.cover === true && !authoredCover && name)) {
    const cover: Slide = { ...emptySlide(), layout: 'cover', title: name }
    groups.push({ original: cover, pages: [cover], raw: name, condensed: false, directions: false })
  }
  let planned = groups.length
  const charts = options.generated ? chartPlan(options.styleHint ?? '') : undefined
  // Page-count recovery can add the missing cover. A numbered request
  // should then refer to the final page, not to the shorter input outline.
  const addCover =
    !groups.length &&
    brief.cover !== false &&
    !!name &&
    !authoredCover &&
    options.pageCount === brief.pages.length + 1
  let offset = 0
  for (const [i, input] of brief.pages.entries()) {
    const first = !groups.length && brief.cover !== false
    const last = i === brief.pages.length - 1
    const { draft, condensed, directions } = structure(input, first, last)
    if (!draft.title) draft.title = i === 0 && name ? name : ''
    if (first && addCover && (draft.grid || /[|｜\t]/.test(draft.body))) offset = 1
    const chartFromRequest = charts?.apply(draft, groups.length + 1 + offset)
    if (options.generated) placeGenerated(draft, first, last)
    const normalized = normalize(draft, first, last)
    const { slide, grid } = normalized
    const tableIssue =
      normalized.tableIssue ??
      (options.generated && !slide.body.trim() && pipeBlock(slide.notes)?.kind === 'table'
        ? '的表格只在备注中。要在放映时显示，请将表格放在讲稿前。'
        : undefined)
    if (first && addCover) offset = Number(slide.layout !== 'cover')
    if (options.generated && !tableIssue && pipeBlock(slide.body)?.kind !== 'code') organiseGenerated(slide)
    if (slide.image)
      budget(
        groups.map((s) => s.original.image),
        slide.image,
      )
    const pages = paginate(slide, palette, grid)
    planned += pages.length
    if (planned > 300) throw new Error('排版后超过 300 页，请按章节分开制作。')
    const chartRequested =
      chartFromRequest || (draft.layout && isData(draft.layout) && draft.layout !== 'table')
    const gridFallback = !!chartRequested && pages.some((page) => page.layout === 'table')
    groups.push({
      original: slide,
      pages,
      raw: sourceText(input),
      condensed,
      directions,
      gridFallback,
      tableIssue,
    })
  }
  const { slides, condensedPages, notices } = settlePages(
    groups,
    palette,
    name,
    options.pageCount,
    brief.cover !== false,
  )
  const deck: Deck = { kind: 'slides', slides, theme: palette, active: 0 }
  const missing = charts?.notice(slides)
  if (missing && !groups.some((g) => g.gridFallback)) notices.push(missing)
  if (options.pageCount !== undefined) assertDeck(deck)
  return { deck, notices, condensedPages }
}

export function composeDeck(title: string, content: unknown, theme?: SlideTheme, pageCount?: number): Deck {
  return composePresentation(title, content, { theme, pageCount }).deck
}

/** The browser/desktop/Android client owns saving and naming the file. */
export async function composePptx(
  title: string,
  content: unknown,
  theme?: SlideTheme,
  pageCount?: number,
): Promise<Uint8Array> {
  const deck = composeDeck(title, content, theme, pageCount)
  if (!deck.slides.some((s) => s.title.trim() || s.body.trim() || s.image || s.subtitle))
    throw new Error('演示内容为空，请先提供主题或逐页大纲。')
  assertDeck(deck)
  const { writeDeck } = await import('./pptx-export')
  return writeDeck(title.trim() || deck.slides[0].title || '演示文稿', deck)
}
