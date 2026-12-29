import { blankPaper, type Paper } from '../../studio/model'
import { inspectPaper } from '../../studio/documents/layout'
import { typeset } from '../../studio/documents/typesetting'
import { manuscript } from './manuscript'
import { headingTitle } from './source'
import { labelOf, presetFormat, recommend, styled } from './presets'

export type Composition = {
  kind: 'document'
  input: string
  source: string
  title: string
  paper: Paper
  summary: string
  detail: string
  notices: string[]
}
function explicit(request: string, key: '封面' | '目录' | '页码') {
  let enabled: boolean | undefined
  const option =
    /(不(?:需要|显示|包含|要|加|用|必|需|带|设)|去掉|取消|无需|省略|无|添加|附带|需要|生成|显示|保留|插入|要|含|加|带|有|附)\s*(?:一个|一页)?((?:独立|自动)?(?:封面|目录|页码)(?:\s*[、和与及或]\s*(?:独立|自动)?(?:封面|目录|页码))*)/gu
  for (const match of request.matchAll(option)) {
    if (match[2].includes(key)) enabled = !/^(?:不|去掉|取消|无|省略)/u.test(match[1])
  }
  return enabled
}
export function composeDocument(input: string, text: string, request: string): Composition {
  const title = headingTitle(input.replace(/[\t\n\r]+/g, ' '))
    .replace(/\.docx$/i, '')
    .trim()
  const source = manuscript(title, text)
  const choice = recommend(title, source.text, request)
  const base = blankPaper(source.text)
  const format = presetFormat(base, choice)
  const instruction = request.normalize('NFKC').slice(0, 5000)
  const toc = explicit(instruction, '目录')
  format.cover = explicit(instruction, '封面') ?? false
  format.contents =
    source.sections > 0 &&
    (toc ?? (choice === 'research' && source.sections >= 4 && source.text.length >= 3600))
  format.pageNumbers = explicit(instruction, '页码') ?? true
  const paper = styled(base, format, choice)
  const parsed = typeset(paper.text)
  const notices = [...source.notices]
  if (toc && !format.contents) notices.push('没有可收录的分级标题，暂未生成目录。')
  if (format.contents) notices.push('请在 Word 中更新目录域，核对页码。')
  const checks = inspectPaper(paper)
  if (checks.some((c) => c.title === '缺少引文来源'))
    notices.push('存在缺少来源的引文标记，请在文稿中补齐并核对题录。')
  if (checks.some((c) => c.title === '检查占位文字') || /待核对|待确认|待核实/u.test(paper.text))
    notices.push('正文有待确认内容，请在定稿前补齐。')
  if (parsed.warnings.length || checks.some((c) => c.title === '独立公式未闭合'))
    notices.push('请在“套用版式”中核对公式和脚注。')
  const summary = '创建 Word 文稿《' + title + '》 · ' + labelOf(choice)
  const info = [
    'A4',
    format.font + ' ' + format.points + ' 磅',
    format.lineSpacing + ' 倍行距',
    format.cover ? '独立封面' : '',
    format.contents ? '自动目录' : '',
    source.sections ? source.sections + ' 节' : '',
    source.tables ? source.tables + ' 张表' : '',
    parsed.equations.size ? parsed.equations.size + ' 处公式标记' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const detail = [info, ...source.changes, ...notices, '', paper.text].join('\n')
  return { kind: 'document', input, source: text, title, paper, summary, detail, notices }
}
