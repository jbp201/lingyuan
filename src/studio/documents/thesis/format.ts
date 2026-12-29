import type { Paper, ThesisAnchor, ThesisLayout } from '../../model'
import { layoutOf } from '../layout'
import { newRules, validFormat, validThesis, type Format } from './schema'

export function currentFormat(paper: Paper): Format {
  const layout = layoutOf(paper)
  const { font, points, margins, contents, cover } = layout
  const { lineSpacing, indent, pageNumbers, citationStyle } = paper
  return {
    font,
    points,
    margins,
    contents: layout.thesis ? contents : true,
    cover,
    lineSpacing,
    indent,
    pageNumbers,
    citationStyle,
    rules: layout.thesis?.rules ?? newRules(),
  }
}

/** Layout changes only. The target paper keeps its own content, imagery and cover fields. */
export function withFormat(paper: Paper, format: Format, start?: ThesisAnchor, end?: ThesisAnchor): Paper {
  if (!validFormat(format)) throw new Error('排版方案的格式值无效，请先核对输入。')
  const { font, points, margins, contents, cover, lineSpacing, indent, pageNumbers, citationStyle, rules } =
    format
  const thesis: ThesisLayout = { version: 1, rules, start, end }
  if (!validThesis(thesis)) throw new Error('请重新选择有效的正文章节。')
  return {
    ...paper,
    style: 'paper',
    lineSpacing,
    indent,
    pageNumbers,
    citationStyle,
    layout: { ...layoutOf(paper), font, points, margins, contents, cover, thesis },
  }
}
export function paperCopy(formatted: Paper) {
  const copy = { ...formatted }
  delete copy.review
  return copy
}
