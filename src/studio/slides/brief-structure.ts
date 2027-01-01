import type { Draft } from './author-input'
import { bodyLines, plainLine } from './format'
import { isData } from './data'
import { em } from './typography'
import { fencedRows, pipeBlock } from './markdown-grid'

const instruction =
  /^(?:[【[(（]?\s*(?:视觉|排版|设计|版式|配图|画面|构图|插画|动画|布局|动效|图像)(?:建议|说明|提示|设计|指导|指引|方案|描述|要求|构想|风格|安排|方向|规划|要点)|(?:visual|design|layout|image)\s*(?:suggestions?|instructions?|notes?|brief|prompts?))\s*(?:[】\])）]\s*)?(?:[：:]|$)/i
const heading = (value: string) =>
  value
    .trim()
    .replace(/^(?:#{1,6}\s*|>\s*|[-*+•]\s+)/, '')
    .replace(/\*\*|__/g, '')
    .trim()
const stepLabel =
  /^(?:第\s*([一二三四五六七八九十\d]+)\s*步\s*[：:、—-]?\s*|(?:step\s*)?0?([1-9]\d?)(?:[.)）、：:]\s*|\s+))(.+)$/i
const template =
  /^(?:(?:起步|填空|实用|笔记|记录|可直接使用的|操作|参考|练习|示范)?模[版板](?:示例)?|课堂练习单|补充材料|附注|小抄)\s*[：:]?$/
const action =
  /^(?:现在就做|立即行动|今日行动|现在行动|课后行动|下一步|行动任务|行动建议|动手试试|现在试试|行动号召)\s*[：:]?$/
const summary = /^(?:记住|牢记|记下|带走|回顾|总结|要点|小结|要记住|记牢|请记住).{0,10}[：:]?$/
const process = /[一二三四五六七八九十\d]步|步骤|流程|阶段|操作方法|操作顺序|实施计划|入门路径|时间线/
const ending = /小结|总结|结论|行动建议|下一步|动手试试|收尾|收束|致谢|结束语|感谢聆听|答疑/
export const noteText = (...parts: (string | undefined)[]) => parts.filter((s) => s?.trim()).join('\n\n')
export const sourceText = (draft: Draft) =>
  [draft.kicker, draft.title, draft.subtitle, draft.body, draft.source].filter(Boolean).join('\n')

export function looksLikeCover(title: string, body: string) {
  const lines = bodyLines(body)
  if (
    lines.length > 2 ||
    em(body) > 88 ||
    body.includes('|') ||
    body.includes('\t') ||
    body.startsWith('$$')
  )
    return false
  if (lines.length < 2) return true
  if (process.test(title) || /指标|数字概览|对照|对比|比较|差异|优缺点|利弊/.test(title)) return false
  return !lines.every((s) => /[:：]\s*[+\-−]?\d/.test(s))
}

/** Follow explicit labels only. A slide on visual design or on a clinical
 * procedure must not lose prose merely because of a word in its title. */
export function structure(input: Draft, first: boolean, last: boolean) {
  const d = { ...input }
  let condensed = false
  const visible: string[] = [],
    instructions: string[] = input.directions ? [input.directions] : []
  let inDirection = false
  const rows = d.body.split('\n')
  const locked = fencedRows(rows)
  const table = d.grid ? undefined : pipeBlock(d.body)
  for (const [i, raw] of rows.entries()) {
    if (
      d.grid ||
      locked.has(i) ||
      (table?.kind === 'table' && i >= table.from && i < table.to) ||
      (table?.kind === 'problem' && /[|｜]/u.test(raw))
    ) {
      visible.push(raw)
      inDirection = false
      continue
    }
    const part = heading(raw)
    if (instruction.test(part)) {
      instructions.push(plainLine(raw))
      inDirection = /[：:]$/.test(part) || !/[：:]/.test(part)
      continue
    }
    if (inDirection && part && !/^#{1,6}\s/.test(raw)) {
      instructions.push(raw.trim())
      continue
    }
    inDirection = false
    visible.push(raw)
  }
  const body = visible.join('\n').trim()
  d.body = body
  if (instructions.length) d.notes = noteText(d.notes, instructions.join('\n'))
  const lines = visible.map(heading).filter(Boolean)
  const plain = !d.layout || d.layout === 'bullets'
  if (!d.grid && !table && !locked.size && body && (!d.layout || !isData(d.layout))) {
    const intro = visible.findIndex((line) => line.trim())
    if (
      first &&
      (!d.layout || d.layout === 'cover' || (d.layout === 'bullets' && instructions.length)) &&
      (d.layout === 'cover' || looksLikeCover(d.title, body))
    ) {
      if (!d.subtitle && lines.length === 2 && (/^###\s/.test(visible[intro]) || instructions.length)) {
        d.subtitle = lines[0]
        d.body = plainLine(lines[1])
      }
      d.layout = 'cover'
    } else if (last && (d.layout === 'closing' || (plain && ending.test(d.title)))) {
      d.layout = 'closing'
      const cue = lines.findIndex((v) => action.test(v))
      if (cue >= 1 && cue < lines.length - 1 && em(lines[cue + 1]) <= 47 && !d.subtitle) {
        const start = summary.test(lines[0]) ? 1 : 0
        const points = lines.slice(start, cue).map(plainLine)
        if (points.length && points.length <= 4) {
          d.subtitle = plainLine(lines[cue + 1])
          d.body = points.join('\n')
          condensed = true
        }
      }
    } else if ((plain || d.layout === 'steps') && lines.length >= 2) {
      const nodes = lines.flatMap((raw, i) => {
        const m = raw.match(stepLabel)
        if (!m) return []
        const n =
          m[1] && !/^\d+$/.test(m[1]) ? '一二三四五六七八九十'.indexOf(m[1]) + 1 : Number(m[1] || m[2])
        return [{ i, n, label: m[3].trim() }]
      })
      if (
        nodes.length > 1 &&
        nodes.every((node, i) => node.n === i + 1) &&
        (d.layout === 'steps' || process.test(d.title) || visible.some((l) => /^###\s+(?:第|0?\d)/.test(l)))
      ) {
        const appendix = lines.findIndex((t, i) => i > nodes.at(-1)!.i && template.test(t))
        const end = appendix < 0 ? lines.length : appendix
        const steps = nodes.map((node, i) => {
          const explanation = lines
            .slice(node.i + 1, nodes[i + 1]?.i ?? end)
            .map(plainLine)
            .join('　')
          return [node.label, explanation].filter(Boolean).join('｜')
        })
        if (nodes[0].i) d.subtitle = noteText(d.subtitle, lines.slice(0, nodes[0].i).join('\n'))
        d.layout = 'steps'
        d.body = steps.join('\n')
        condensed = appendix >= 0
      }
    }
  }
  if (condensed) {
    d.notes = noteText(input.notes, input.directions, '完整原文\n' + sourceText(input))
    const lead = d.title.match(
      /^(行动小结|行动建议|结论与展望|总结|收尾|[二三四五六七八九十\d]+步入门)[：:]\s*(.+)$/,
    )
    if (!d.kicker && lead) {
      d.kicker = lead[1]
      d.title = lead[2]
    }
  }
  return { draft: d, condensed, directions: instructions.length > 0 }
}

/** A continuation is eligible only immediately after a matching prose page.
 * Do not combine a cropped illustration, a data page, or differently credited material. */
export function joinProse<T extends Draft>(slides: T[]) {
  const pages: T[] = []
  let merges = 0,
    sequence = 1
  for (const s of slides) {
    const previous = pages.at(-1)
    const continuation = s.title.match(/^(.+?)\s*[（(]续(?:\s*(\d+))?[)）]$/)
    if (
      previous &&
      continuation &&
      previous.title.trim() === continuation[1].trim() &&
      (!continuation[2] || Number(continuation[2]) === sequence + 1) &&
      previous.layout === 'bullets' &&
      s.layout === 'bullets' &&
      !previous.image &&
      !s.image &&
      s.source === previous.source &&
      s.kicker === previous.kicker &&
      s.theme === previous.theme &&
      s.subtitle === previous.subtitle &&
      s.build === previous.build
    ) {
      previous.body = [previous.body, s.body].filter(Boolean).join('\n')
      previous.notes = noteText(previous.notes, s.notes)
      previous.directions = noteText(previous.directions, s.directions) || undefined
      merges++
      sequence++
    } else {
      pages.push({ ...s })
      sequence = 1
    }
  }
  return { pages, merges }
}
