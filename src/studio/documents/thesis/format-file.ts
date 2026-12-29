import { citeLabels } from '../../research/citations'
import { standardMargins, validFormat, type Format } from './schema'

const kind = 'lingyuan.paper-format'
const limit = 128 * 1024

/** A profile file contains only a validated scalar format. No display name, dates,
 * manuscript, identifiers, section pointers or sample content can enter the payload. */
export function formatBytes(settings: Format) {
  if (!validFormat(settings)) throw new Error('排版选项不完整，请先核对格式。')
  return new TextEncoder().encode(JSON.stringify({ format: kind, version: 1, settings }, null, 2))
}
export function parseFormat(bytes: Uint8Array): Format {
  if (bytes.length > limit) throw new Error('请选择灵元导出的纯格式 JSON 文件。')
  let input: unknown
  try {
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Error('无法读取格式 JSON，请核对文件。')
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const root = input as Record<string, unknown>
    if (
      root.format === kind &&
      root.version === 1 &&
      Object.keys(root).length === 3 &&
      validFormat(root.settings)
    )
      return root.settings
  }
  throw new Error('文件不是受支持的排版方案，或包含额外字段。当前设置未更改。')
}
export async function readFormat(file: File) {
  if (!/\.json$/i.test(file.name) || file.size > limit)
    throw new Error('请选择灵元导出的纯格式 JSON 文件。')
  return parseFormat(new Uint8Array(await file.arrayBuffer()))
}
export function describeFormat(format: Format) {
  const { rules } = format
  const m = rules.margins ?? standardMargins(format.margins)
  const header = { none: '不显示', title: '文稿题名', authorTitle: '署名与题名', chapter: '本章标题' }[
    rules.header
  ]
  const numbers = { upperRoman: 'I、II', lowerRoman: 'i、ii', decimal: '1、2', none: '不显示' }[
    rules.frontNumbers
  ]
  const chapters = { keep: '保留原文', chapter: '第1章、1.1', decimal: '1、1.1' }[rules.numbering]
  const captions = { keep: '不添加编号', continuous: '全文连续', chapter: '按章编号' }[rules.captions]
  return [
    `正文 · ${format.font} ${format.points} 磅 · ${rules.western}`,
    `段落 · ${format.indent ? '首行缩进两字符' : '不缩进'} · ${rules.fixedLine ? '固定 ' + rules.fixedLine + ' 磅' : format.lineSpacing + ' 倍行距'} · 段前 ${rules.bodyBefore} 磅，段后 ${rules.bodyAfter} 磅`,
    `A4 上下左右边距 · ${m.top} / ${m.bottom} / ${m.left} / ${m.right} 厘米`,
    `页眉 · ${header} · 页眉与页脚距离 ${m.header} / ${m.footer} 厘米`,
    format.pageNumbers
      ? `页脚 · ${rules.footer === 'center' ? '居中' : '居右'} · 前置页 ${numbers} · 正文从 ${rules.mainStart} 起`
      : '页脚 · 不显示页码',
    format.cover ? `封面 · 使用本稿字段${rules.omitCoverTitle ? '，省略文首题名' : ''}` : '封面 · 不生成',
    format.contents
      ? `目录 · ${rules.depth} 级 · 前置内容${rules.contentsAt === 'after' ? '之后' : '之前'} · ${rules.includeFront ? '收录' : '不收录'}前置标题`
      : '目录 · 不生成',
    `章节 · ${rules.newChapter ? '分章另起页' : '连续排版'} · ${chapters}${rules.numbering !== 'keep' && rules.preserveHeadingText ? '，保留原数字' : ''}`,
    ...rules.headings.map(
      (h, i) =>
        `${['一级', '二级', '三级'][i]}标题 · ${h.font} ${h.points} 磅 · ${h.bold ? '加粗' : '常规'} · ${h.align === 'center' ? '居中' : '左对齐'} · 段前 ${h.before} 磅，段后 ${h.after} 磅`,
    ),
    `图表 · ${rules.table === 'three' ? '三线表' : '网格表'} · 题注${captions} · ${rules.captionPoints} 磅`,
    '引文 · ' + citeLabels[format.citationStyle],
  ]
}
