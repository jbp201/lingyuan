import type { Paper, PaperLayout } from '../model'
import { citationTokens, compileCitations } from '../research/citations'
import { openDisplay } from './typesetting'
import { outlineOf, planFor, type Heading } from './thesis/plan'

export function layoutOf(paper: Paper): PaperLayout {
  return (
    paper.layout ?? {
      font: paper.style === 'memo' ? '微软雅黑' : '宋体',
      points: 12,
      margins: paper.style === 'paper' ? 'binding' : 'normal',
      contents: false,
      cover: false,
      school: '',
      category: '',
      major: '',
      student: '',
      supervisor: '',
      date: '',
    }
  )
}

export function coverOf(title: string, paper: Paper, headings?: Heading[]) {
  const style = layoutOf(paper)
  return {
    title:
      (style.thesis
        ? (headings ?? outlineOf(paper.text)).find((h) => h.level === 1)?.title
        : paper.text.match(/^#\s+(.+)$/m)?.[1]?.trim()) || title,
    school: style.school,
    category: style.category,
    date: style.date,
    fields: [
      ['专业', style.major],
      ['作者', paper.author],
      ['学号', style.student],
      ['指导教师', style.supervisor],
    ].filter(([, text]) => Boolean(text.trim())),
  }
}

export type Check = { title: string; hint: string; at: number; length: number }

export function inspectPaper(paper: Paper): Check[] {
  const { text } = paper
  const citations = compileCitations(text, paper.references, paper.citationStyle)
  const issues: Check[] = []
  const unclosed = openDisplay(text)
  if (unclosed >= 0)
    issues.push({ title: '独立公式未闭合', hint: '请检查独立行的 $$ 结束符。', at: unclosed, length: 2 })
  if (paper.layout?.thesis) {
    const plan = planFor(outlineOf(text), paper.layout.thesis)
    if (plan.error) issues.push({ title: '检查分节与标题', hint: plan.error, at: 0, length: 0 })
  }
  const lines = text.split('\n')
  const paragraphs = new Set<string>()
  let depth = 0,
    offset = 0,
    code = false
  for (const line of lines) {
    const clean = line.trim()
    const mark = (title: string, hint: string) =>
      issues.push({ title, hint, at: offset, length: line.length })
    if (/^```/.test(clean)) code = !code
    if (!code && clean) {
      const heading = clean.match(/^(#{1,6})\s+(.+)$/)
      if (heading) {
        if (depth && heading[1].length > depth + 1)
          mark('标题层级跳跃', '从 ' + depth + ' 级直接进入 ' + heading[1].length + ' 级。请核对层级。')
        depth = heading[1].length
      }
      if (/(?:填写此处|待补充|待填写|论文题目|关键词一|\{\{.+?\}\}|TODO\b|TBD\b)/i.test(clean))
        mark('检查占位文字', clean.slice(0, 95))
      if (clean.length > 24 && !heading && !/^\|/.test(clean)) {
        if (paragraphs.has(clean)) mark('发现重复段落', clean.slice(0, 95))
        paragraphs.add(clean)
      }
      if (/[。，；：]{2,}/u.test(clean)) mark('请检查连续标点', clean.slice(0, 95))
    }
    offset += line.length + 1
  }
  if (code)
    issues.push({ title: '代码块未闭合', hint: '需要补上末尾的三个反引号。', at: text.length, length: 0 })
  // A key can appear first in a code example, or prefix another key.
  // Reuse the compiler's actual spans, including the page locator.
  const first = new Map<string, { at: number; length: number }>()
  for (const hit of text.matchAll(citationTokens()))
    if (hit[1] && !first.has(hit[1])) first.set(hit[1], { at: hit.index!, length: hit[0].length })
  for (const key of citations.unresolved) {
    issues.push({
      title: '缺少引文来源',
      hint: '请在“引文”中补全 [@' + key + ']。',
      ...first.get(key)!,
    })
  }
  for (const item of citations.ordered) {
    const note = first.get(item.key)!
    const missing = [!item.title && '题名', !item.authors.length && '作者', !item.year && '年份'].filter(
      Boolean,
    )
    if (missing.length)
      issues.push({ ...note, title: '题录字段缺失', hint: item.key + ' 缺少 ' + missing.join('、') + '。' })
    if (item.flag)
      issues.push({ ...note, title: '需要回原文复核', hint: '题录可能关联撤稿或更正。' + item.title })
    if (item.provenance === 'local')
      issues.push({ ...note, title: '来源尚未联网核对', hint: item.title || item.doi || item.key })
  }
  return issues
}
