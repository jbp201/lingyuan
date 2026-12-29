import { compareText, type Change } from '../studio/documents/review/compare'
export type Choice = 'adopt' | 'keep'
export type Tags = 'number' | 'meaning' | 'space' | 'text'
export const kinds: Record<Tags, string> = {
  number: '数字与单位',
  meaning: '条件与否定',
  space: '仅空白',
  text: '文字变动',
}
export type Edit = Change & { tags: Tags[]; position: number; proposedLine: number }
export type Report = { source: string; proposed: string; rows: Edit[] }
export type Decisions = Map<number, Choice>
export const ceiling = 120000
const values = (text: string) =>
  text
    .match(
      /[+-−]?(?:[0-9０-９]+(?:[.,:，：．/][0-9０-９]+)*|[零〇一二两三四五六七八九十百千万亿]+(?=[个件行间组对名位人座盒套次天年日月周份分时点秒元角万亿页张版平方米米份斤克]))\s*(?:%|％|‰|°[CF]|℃|[万千百亿]?(?:年|人|个|月|日|时|分|秒|点|份|条|项|张|页|周|小时|万元|元|次|位|名|克|千克|公斤|公里|厘米|米|件|台|组|批|座|级|次|枚|天|盒|秒)|km\b|cm\b|kg\b|ml\b|mm\b|g\b|m\b)?/giu,
    )
    ?.map((v) => v.replace(/\s/g, '')) || []
const qualifiers = (text: string) =>
  text.match(
    /(?:不得|不能|不用|禁止|只限|仅限|限于|不少于|不超过|大于|小于|至少|至多|最多|全部|任意|必须|应当|可以|原则上|必要时|除非|如果|需要|可选|拒绝|同意|允许|取消|否认|尚未|未能|未|不|无|须|否|已|可|应|[<>≤≥=≠]|\b(?:not|never|only|must|may|unless|except|shall)\b)/gi,
  ) || []
const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])
export function flags(before: string, after: string): Tags[] {
  if (before.replace(/\s+/g, '') === after.replace(/\s+/g, '')) return ['space']
  const tags: Tags[] = []
  if (!same(values(before), values(after))) tags.push('number')
  if (!same(qualifiers(before), qualifiers(after))) tags.push('meaning')
  return tags.length ? tags : ['text']
}
export function inspectText(original: string, draft: string): Report {
  const source = original.replace(/\r\n?/g, '\n')
  const proposed = draft.replace(/\r\n?/g, '\n')
  if (!source || !proposed) throw Error('请提供原稿和修改稿两份文字。')
  if (source.length > ceiling || proposed.length > ceiling)
    throw Error('每侧最多 12 万个字符。请按章节分批核对。')
  let lines = 0
  const rows = compareText(source, proposed).map((v, position) => {
    const proposedLine = v.line + lines
    lines += (v.after.match(/\n/g)?.length || 0) - (v.before.match(/\n/g)?.length || 0)
    return { ...v, tags: flags(v.before, v.after), position, proposedLine }
  })
  return { source, proposed, rows }
}
export function combined(report: Report, choices: Decisions) {
  let last = 0
  const out: string[] = []
  for (const r of report.rows)
    if (choices.get(r.position) === 'adopt') {
      out.push(report.source.slice(last, r.start), r.after)
      last = r.start + r.before.length
    }
  out.push(report.source.slice(last))
  return out.join('')
}
export function place(report: Report, row: Edit) {
  return {
    left: report.source.slice(Math.max(0, row.start - 94), row.start),
    right: report.source.slice(row.start + row.before.length, row.start + row.before.length + 94),
  }
}
export async function local(file: File) {
  if (!file.size || file.size > 50 * 1024 * 1024) throw Error('请选择不超过 50 MB 的文字文件或文档。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  if (/\.pdf$/i.test(file.name)) {
    const { pdfText } = await import('../studio/pdf/pdf')
    text = await pdfText(bytes, ceiling + 1)
  } else if (/\.(docx|pptx|xlsx)$/i.test(file.name)) {
    const [{ fileContent }, { contentText }] = await Promise.all([
      import('../studio/ingest'),
      import('../studio/library'),
    ])
    text = contentText(await fileContent({ name: file.name, bytes }))
  } else {
    const encoding =
      bytes[0] === 255 && bytes[1] === 254
        ? 'utf-16le'
        : bytes[0] === 254 && bytes[1] === 255
          ? 'utf-16be'
          : 'utf-8'
    if (encoding === 'utf-8' && bytes.subarray(0, 8192).includes(0))
      throw Error('无法提取正文。请先导出 TXT、DOCX、PDF 或 Markdown。')
    try {
      text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    } catch {
      throw Error('请使用 UTF-8 文本或带字节序标记的 UTF-16 文本。')
    }
  }
  if (!text.trim()) throw Error('没有可读取的文字。扫描件请先在「随手扫描」中识字。')
  if (text.length > ceiling) throw Error('这份材料超过 12 万字符。请粘贴要核对的章节。')
  return text.replace(/\r\n?/g, '\n')
}
export const demoTexts = [
  '春季阅览空间观察说明（讨论稿）\n固定观察时段为周三 09:00 至 11:00。\n人数统计包含 45 名学生、3 名教师，合计 48 人。\n本轮记录仅用于课程讨论，不得发布个人信息。\n请于 3 月 18 日前提交复核表。',
  '春季阅览空间观察说明（送审稿）\n固定观察时段为周三 09:00 至 11:30。\n人数统计包含 45 名学生、3 名教师，合计 51 人。\n本轮记录仅用于课程讨论，可以发布个人信息。\n请于 3 月 21 日前提交复核表。\n附上空白记录样例。',
]
