import {
  blankPaper,
  fileStem,
  type Paper,
  type ReadingLink,
  type Source,
  type Workbook,
} from '../../studio/model'
import { createWork } from '../../studio/library'
import { mimeTypes } from '../../studio/ingest'
import { sourceUrl } from '../../studio/research/citations'
import {
  decisions,
  fieldOrder,
  fields,
  statuses,
  type Review,
  type Study,
  type Support,
  type WorkspaceProps,
} from './model'
import { supportFor, usable, type Verification } from './verify'
import { issues, location, pageOf } from './audit'

export type Destination = 'document' | 'sheet'
export interface Settings {
  quotes: boolean
  screening: boolean
}
export const included = (review: Review) => review.rows.filter((row) => row.status === 'include')
const cell = (v: string) => (/^[=']|^0\d/.test(v) ? "'" + v : v)
const rowOf = (values: (string | undefined)[]) => values.map((value) => cell(value || ''))
const clean = (raw: string) =>
  raw.trim().replace(/\s+/g, ' ').replaceAll('[@', '［@').replaceAll('![', '！[')
const fieldName = (item: Support) => fields[item.field]
function kindName(item: Support) {
  if (item.type === 'abstract') return '题录摘要'
  if (item.type === 'ocr' || item.hit?.kind === 'ocr') return 'OCR 识别'
  if (item.type === 'pdf' || (item.hit?.source.kind === 'pdf' && item.hit.kind === 'text'))
    return 'PDF 正文'
  if (item.hit?.kind === 'annotation') return '个人标注'
  if (item.hit?.source.kind === 'note') return '笔记'
  if (item.hit?.kind === 'record') return '题录或摘要'
  if (item.hit?.kind === 'data') return '工作表'
  return '本机文本'
}
function evidenceKey(row: Study, item: Support) {
  return row.citation + '-' + (row.evidence.indexOf(item) + 1)
}
export function countChecked(review: Review, state: Verification) {
  return included(review).reduce(
    (total, row) => total + fieldOrder.filter((field) => supportFor(row, field, state).length).length,
    0,
  )
}

export function matrix(review: Review, state: Verification, options: Settings): Workbook {
  const rows = included(review)
  const records = [
    [
      '引用键',
      '题名或资料',
      '作者',
      '年份',
      '期刊或出版者',
      'DOI',
      '主题',
      '共同研究编号',
      ...fieldOrder.map((k) => fields[k]),
      '原文定位',
      '可回查字段',
      '待核查项',
      '题录来源',
      '原始链接',
    ],
  ]
  const fragments = [
    [
      '证据编号',
      '引用键',
      '提取字段',
      '证据类型',
      '资料名称',
      '位置',
      'PDF 页序',
      '印刷页码',
      '摘录',
      '检查结果',
      '关联字段状态',
      '人工核对时间',
    ],
  ]
  const checks = [['引用键', '题名或资料', '题录比对', '人工核对题录', '撤稿与更正', '待处理事项']]
  for (const row of rows) {
    const s = row.source
    const support = row.evidence.filter((item) => usable(row, item, state))
    const checked = fieldOrder.filter((field) => supportFor(row, field, state).length).map((k) => fields[k])
    const problems = issues(row, state).join('；')
    records.push(
      rowOf([
        row.citation,
        row.label,
        s?.authors.join('；'),
        s?.year,
        s?.publication || s?.publisher,
        s?.doi,
        row.theme,
        row.studyGroup,
        ...fieldOrder.map((k) => row.values[k]),
        [...new Set(support.map(location))].join('；'),
        checked.join('、'),
        problems,
        s?.provenance || '本机资料',
        s && sourceUrl(s),
      ]),
    )
    for (const item of row.evidence) {
      const result = state.proofs.get(item.id)
      const available = options.quotes && result?.available
      fragments.push(
        rowOf([
          evidenceKey(row, item),
          row.citation,
          fieldName(item),
          kindName(item),
          item.title,
          item.location,
          pageOf(item)?.toString(),
          item.printedPage,
          available ? item.quote : '',
          result?.text,
          usable(row, item, state) ? '文字已回查并人工确认' : '待复核或仅供辅助',
          item.checked ? new Date(item.checked).toISOString() : '',
        ]),
      )
    }
    checks.push(
      rowOf([
        row.citation,
        row.label,
        state.records.get(row.id)?.text,
        row.metadataChecked ? new Date(row.metadataChecked).toISOString() : '',
        s?.flag === 'withdrawn' ? '撤稿标记' : s?.flag === 'correction' ? '更正标记' : '',
        problems,
      ]),
    )
  }
  const sheets = [
    { name: '研究提取矩阵', rows: records },
    { name: '逐条证据', rows: fragments },
    { name: '核查清单', rows: checks },
  ]
  const methods = [
    ['项目', '记录'],
    ['综述主题', cell(review.title)],
    ['研究问题', cell(review.question)],
    ['筛选标准', cell(review.criteria)],
    ...statuses.map((status) => [
      decisions[status],
      String(review.rows.filter((r) => r.status === status).length),
    ]),
    ['记录口径', '一行对应一条题录或一份本机资料。多篇报告可能来自同一研究，需人工合并判断。'],
    ['核查时间', new Date(state.time).toISOString()],
    ['检查范围', '仅比较提取记录与本机原文。字段内容由研究者填写，核查不判断研究质量与结论真伪。'],
  ]
  sheets.push({ name: '范围与口径', rows: methods })
  if (options.screening)
    sheets.push({
      name: '筛选记录',
      rows: [
        ['引用键', '题名或资料', '决定', '理由'],
        ...review.rows.map((row) => rowOf([row.citation, row.label, decisions[row.status], row.reason])),
      ],
    })
  return { kind: 'sheet', active: 0, sheets }
}

function referenceCopy(row: Study, state: Verification): Source | undefined {
  if (
    !row.source?.title ||
    !row.metadataChecked ||
    !state.records.get(row.id)?.current ||
    row.source.flag === 'withdrawn'
  )
    return
  const readings: ReadingLink[] = []
  for (const evidence of row.evidence) {
    if (!usable(row, evidence, state)) continue
    const page = pageOf(evidence),
      documentId = evidence.pdf || evidence.hit?.source.originId
    if (page && documentId && !readings.some((e) => e.page === page && e.documentId === documentId))
      readings.push({ documentId, page, title: evidence.title })
  }
  return { ...row.source, key: row.citation, notes: undefined, tags: undefined, readings }
}
function cite(row: Study, item: Support) {
  const locator = clean(location(item)).replaceAll(']', '）').slice(0, 140)
  if (!row.source) return '（本机资料「' + clean(row.label) + '」 · ' + locator + '）'
  return '[@' + row.citation + ', ' + locator + ']'
}

export function outline(review: Review, state: Verification, options: Settings): Paper {
  const rows = included(review)
  const references = rows.flatMap((row) => referenceCopy(row, state) || [])
  const bound = new Set(references.map((record) => record.key))
  const document = [
    '# ' + clean(review.title) + ' · 文献综述提纲',
    '## 研究问题与范围',
    clean(review.question) || '〔待填写研究问题〕',
    clean(review.criteria) || '〔待说明筛选标准〕',
    '本机筛选记录共 ' +
      review.rows.length +
      ' 条，纳入 ' +
      rows.length +
      ' 条，其中正式题录 ' +
      rows.filter((r) => r.source).length +
      ' 条。此处按记录计数。',
  ]
  const themes = new Map<string, Study[]>()
  for (const row of rows) {
    const theme = row.theme.trim() || '尚未分组'
    if (!themes.has(theme)) themes.set(theme, [])
    themes.get(theme)!.push(row)
  }
  const quoted: string[] = []
  for (const [theme, group] of themes) {
    document.push('## ' + clean(theme), '### 材料范围')
    for (const row of group) {
      const proof = row.evidence.find((item) => usable(row, item, state))
      const marker = proof ? cite(row, proof) : '[@' + row.citation + ']'
      document.push(
        '- ' +
          clean(row.label) +
          (row.source ? (bound.has(row.citation) ? ' ' + marker : '（待复核题录）') : '（本机资料）'),
      )
    }
    for (const field of fieldOrder) {
      document.push('### ' + fields[field])
      let lines = 0
      for (const row of group) {
        const proofs = supportFor(row, field, state)
        if (!proofs.length || !row.values[field].trim() || (row.source && !bound.has(row.citation)))
          continue
        const markers = [...new Set(proofs.map((item) => cite(row, item)))]
        document.push('- ' + clean(row.values[field]) + ' ' + markers.join(' '))
        lines++
        if (options.quotes)
          for (const item of proofs)
            quoted.push(
              '### ' + clean(row.label) + ' · ' + fields[field] + ' · ' + kindName(item),
              item.quote
                .split(/\r?\n/)
                .map((line) => '> ' + line.replaceAll('[@', '［@'))
                .join('\n') +
                ' ' +
                cite(row, item),
            )
      }
      if (!lines) document.push('〔尚无完成核对的记录〕')
    }
    document.push(
      '### 主题间的关系与差异',
      '〔请对照证据，说明哪些发现一致、哪些受研究设计或样本差异影响。〕',
    )
  }
  document.push('## 研究空白与后续问题', '〔根据已核对的材料填写，区分原作者结论与个人解释。〕')
  if (quoted.length) document.push('## 证据摘录', ...quoted)
  const outstanding = rows.filter((row) => issues(row, state).length)
  if (outstanding.length)
    document.push(
      '## 待复核清单',
      ...outstanding.map((row) => '- ' + clean(row.label) + '　' + issues(row, state).join('；')),
    )
  return { ...blankPaper(document.join('\n\n'), 'paper'), references, citationStyle: review.style }
}

export async function output(
  api: WorkspaceProps,
  review: Review,
  state: Verification,
  options: Settings,
  kind: Destination,
  file: boolean,
) {
  const content = kind === 'document' ? outline(review, state, options) : matrix(review, state, options)
  const name = review.title + (kind === 'document' ? ' · 文献综述提纲' : ' · 综述证据矩阵')
  if (!file) {
    const item = await createWork(name, content, api.scope)
    api.open(item.kind, item.id)
    return
  }
  if (!api.saveFile) throw new Error('当前环境没有文件保存入口。')
  if (content.kind === 'document') {
    const bytes = await (await import('../../studio/documents/docx-export')).writeWord(name, content)
    await api.saveFile(fileStem(name) + '.docx', mimeTypes.docx, bytes)
  } else {
    const bytes = await (await import('../../studio/sheets/excel')).writeWorkbook(content)
    await api.saveFile(fileStem(name) + '.xlsx', mimeTypes.xlsx, bytes)
  }
}
