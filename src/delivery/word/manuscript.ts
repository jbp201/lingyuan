import { closesFence, fenceAt } from '../../studio/documents/thesis/plan'
import { splitTableRow } from '../../studio/sheets/delimited'
import { bodyLines, envelope, headingTitle, isFormTitle } from './source'

const strong = /^(\*\*|__)([^#\n]+?)\1$/u
const itemMarker = /^(?:[-*+•◦▪]|\d+[.)、])\s+\S/u
const number = '一二三四五六七八九十百'
const section = new RegExp('^(?:第[' + number + '0-9]+章(?:[ 　、：:]|$)|[' + number + ']{1,4}[、．])', 'u')
const subhead = new RegExp('^[（(][' + number + ']{1,4}[）)]', 'u')
const fields =
  /^(会议时间|时间|日期|会议地点|地点|召集人|主持人|参会人员|参会人|出席人员|列席人员|记录人|主送|抄送|报送时间|报送方式|联系人|联系方式|授课对象|课程名称|学时|授课教师|课题名称|负责人|截止时间)([：:])([ \t]*\S.*)$/u
const shortSection =
  /^(?:会议议题|会议内容|讨论要点|主要结论|会议决议|待办事项|行动项|后续安排|相关要求|工作要求|时间安排|报名方式|注意事项|教学目标|学习目标|教学重点|课堂活动|教学过程|课堂练习|课后作业|课后练习|知识要点|摘要|研究背景|研究目标|研究问题|研究内容|研究方法|研究设计|技术路线|进度安排|预期成果|参考文献)$/u
const comparable = (text: string) => headingTitle(text).normalize('NFKC').replace(/\s+/gu, ' ')
const labelOnly = (text: string) =>
  text.length <= 42 && !/[，、。；：:！？,.!?|]/u.test(text.replace(section, '').replace(subhead, ''))

/** Only the explicit math/katex language denotes an equation. A course
 * example in a latex, python or Markdown fence remains literal code. */
function mathBlocks(lines: string[]) {
  let fence = '',
    count = 0
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i]
    if (fence) {
      if (closesFence(row, fence)) fence = ''
      continue
    }
    fence = fenceAt(row)
    if (!fence || !/^(?:math|katex)$/i.test(row.trim().slice(fence.length).trim())) continue
    let end = i + 1
    while (end < lines.length && !closesFence(lines[end], fence)) end++
    if (end >= lines.length) break
    const value = lines
      .slice(i + 1, end)
      .join('\n')
      .trim()
    const marked =
      /^(?:\$\$[\s\S]+\$\$|\\\[[\s\S]+\\\]|\\begin\{equation\*?\}[\s\S]+\\end\{equation\*?\})$/u.test(value)
    if (
      value &&
      (marked || !value.includes('$$')) &&
      !/\\(?:documentclass|begin\{document\})/.test(value)
    ) {
      lines[i] = lines[end] = marked ? '' : '$$'
      count++
    }
    i = end
    fence = ''
  }
  return count
}

function separator(value: string) {
  if (!value.includes('|') || !/^[|:\s-]+$/.test(value)) return
  const cells = splitTableRow(value)
  if (!cells.length || !cells.every((c) => /^:?-+:?$/.test(c))) return
  return '| ' + cells.map((c) => c.replace(/-+/, '---')).join(' | ') + ' |'
}

function tableSyntax(row: string) {
  // GFM otherwise treats pipes inside code and absolute values as columns.
  return row.replace(/(`+)[^`\n]*?\1|(?<!\\)\$[^$\n]+\$|\\\([^\n]*?\\\)/g, (part) =>
    part.replace(/(?<!\\)\|/g, (_, at: number) =>
      part.startsWith('`') ? '\\|' : '\\vert' + (/[a-z]/i.test(part[at + 1]) ? ' ' : ''),
    ),
  )
}

export type Manuscript = {
  text: string
  notices: string[]
  changes: string[]
  sections: number
  tables: number
}

/** Applied only while preparing a newly generated document. Existing works,
 * review offsets, citation keys and per-manuscript anchors are never rewritten. */
export function manuscript(inputTitle: string, raw: string): Manuscript {
  const env = envelope(raw)
  const title = headingTitle(inputTitle.replace(/[\t\n\r]+/g, ' ')).trim()
  if (!title || !env.text.trim()) throw Error('请提供文稿标题和完整正文。')
  const source = env.text.split('\n')
  const formulas = mathBlocks(source)
  const { lines, plain, visible, openFence, hasSpeakerNotes } = bodyLines(source.join('\n'))
  if (hasSpeakerNotes)
    throw Error('文稿中检测到幻灯片页序或讲者备注。请按要求整理成独立文稿，保留原有事实并去除幻灯片提示。')
  const notices: string[] = [],
    changes: string[] = []
  if (openFence) notices.push('代码围栏没有闭合，请检查末段。')
  if (env.wrapped) changes.push('已移除最外层 Markdown 围栏')
  if (env.preamble) changes.push('已略去文稿前的引导语')
  if (formulas) changes.push('已识别 ' + formulas + ' 处独立公式')
  const first = lines.findIndex((v) => v.trim())
  const lead = plain[first] || ''
  const knownTitle = headingTitle(lead)
  const leading = lead.match(/^(#{1,6})\s+/)?.[1].length
  const same = !!lead && comparable(lead) === comparable(title)
  const initial = !!lead && (same || isFormTitle(lead) || (leading === 1 && !shortSection.test(knownTitle)))
  const at = initial ? first : plain.findIndex((line) => /^#\s+/.test(line))
  const promote = !initial && at >= 0 && at <= first + 12 && comparable(plain[at]) === comparable(title)
  const main = initial ? knownTitle : promote ? headingTitle(plain[at]) : title
  const useHeading = initial || promote
  let begin = useHeading ? at + 1 : 0,
    duplicates = 0
  if (useHeading && /^={3,}$/.test(plain[begin] || '')) begin++
  if (useHeading) {
    for (let i = begin; i < lines.length; i++) {
      if (!lines[i].trim()) continue
      if (!plain[i] || comparable(plain[i]) !== comparable(main)) break
      duplicates++
      begin = i + 1
    }
  }
  if (duplicates) changes.push('已合并文首 ' + duplicates + ' 个重复题名')
  if (!initial) changes.push('已将作品标题置于文首')
  const result = ['# ' + main, '', ...(promote ? lines.slice(0, at) : [])]
  const firstDepth = plain
    .slice(begin)
    .find((line) => /^#{1,6}\s+/.test(line))
    ?.match(/^#+/)?.[0].length
  let shift =
    firstDepth === 1 ? 1 : initial && leading && leading > 1 && firstDepth === leading + 1 ? 1 - leading : 0
  let tables = 0,
    sections = 0,
    flags = 0,
    titles = 0,
    bullets = 0,
    irregular = 0,
    compact = 0
  const count = visible.filter((v) => section.test(headingTitle(v)) && labelOnly(headingTitle(v))).length
  for (let i = begin; i < lines.length; i++) {
    const row = lines[i],
      text = plain[i]
    if (!text) {
      result.push(row)
      continue
    }
    // A new unindented paragraph after a list is a separate Word paragraph.
    // Keep it outside the final item in the editable Markdown preview too.
    if (i > begin && itemMarker.test(plain[i - 1]) && !itemMarker.test(text) && !/^[ \t]/.test(row))
      result.push('')
    const heading = text.match(/^(#{1,6})[ \t]+(\S.*)$/)
    if (heading) {
      if (heading[1].length === 1) shift = 1
      const level = Math.min(6, Math.max(2, heading[1].length + shift))
      const body = headingTitle(heading[2])
      result.push('#'.repeat(level) + ' ' + body)
      if (level !== heading[1].length) titles++
      if (level === 2) sections++
      continue
    }
    const rule = separator(plain[i + 1] ?? '')
    if (text.includes('|') && rule) {
      const header = tableSyntax(row)
      const width = splitTableRow(header).length
      if (splitTableRow(rule).length !== width) irregular++
      if (!splitTableRow(plain[i + 1]).every((c) => /^:?-{3,}:?$/.test(c))) compact++
      result.push(header, rule)
      tables++
      i++
      const bordered = header.trim().startsWith('|') && header.trim().endsWith('|')
      while (
        i + 1 < lines.length &&
        plain[i + 1]?.includes('|') &&
        !/^(?:#{1,6}\s|表题[：:]|!\[)/.test(plain[i + 1])
      ) {
        const value = tableSyntax(lines[i + 1])
        if (bordered && !value.trim().startsWith('|') && !value.trim().endsWith('|')) {
          result.push('')
          break
        }
        const cells = splitTableRow(value)
        if (cells.length !== width) {
          if (!value.trim().startsWith('|') && !value.trim().endsWith('|')) {
            result.push('')
            break
          }
          irregular++
        }
        result.push(value)
        i++
      }
      continue
    }
    const candidate = headingTitle(text)
    if (
      labelOnly(candidate) &&
      ((count > 1 && section.test(candidate)) ||
        (sections > 0 && subhead.test(candidate)) ||
        (strong.test(text) && shortSection.test(candidate)))
    ) {
      const nested = subhead.test(candidate)
      result.push((nested ? '### ' : '## ') + candidate)
      if (!nested) sections++
      titles++
      continue
    }
    const info = text
      .replace(/^(\*\*|__)([^*：:\n]{1,12})([：:])\1/u, '$2$3')
      .replace(/^(\*\*|__)([^*：:\n]{1,12})\1([：:])/u, '$2$3')
      .match(fields)
    if (info) {
      result.push('**' + info[1] + '**' + info[2] + info[3] + '  ')
      flags++
      continue
    }
    if (/^\s*[•◦▪]\s+/.test(row)) {
      result.push(row.replace(/^(\s*)[•◦▪][ \t]+/, '$1- '))
      bullets++
      continue
    }
    result.push(row)
  }
  if (irregular) notices.push('表格有 ' + irregular + ' 行与表头列数不一致，已保留原有单元格，请核对。')
  if (titles) changes.push('已整理 ' + titles + ' 个分级标题')
  if (flags) changes.push('已标出 ' + flags + ' 个原有信息项')
  if (compact) changes.push('已整理 ' + compact + ' 个表格的分隔行')
  if (bullets) changes.push('已识别 ' + bullets + ' 个项目符号')
  const text = result.join('\n').trimEnd()
  if (!text.slice(text.indexOf('\n') < 0 ? text.length : text.indexOf('\n')).trim())
    notices.push('目前只有题名，请补充正文。')
  return { text, notices, changes, sections, tables }
}
