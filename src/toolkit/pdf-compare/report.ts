import { kinds } from '../compare'
import { short, clean, terms, pageSize, changes, countBy, type ExportArgs, type Entry } from './model'
import { excerpts } from './text'
export const caution =
  '按 PDF 文件内的实际页序。自动配对仅供复核，可能将换序页列为增删。未识别图片文字，不检查签名、附件、隐藏图层或批注对象。未见差异不代表文件相同。'
const field = (s: string) => clean(s).replace(/[\uFFFE\uFFFF]/g, '')
function dimensions(e: Entry) {
  return [e.a, e.b].map((p) => (p ? pageSize(p, true) + ' · ' + p.rotate + '°' : ''))
}
export function summary({ job, entries, marks, options }: ExportArgs) {
  const count = countBy(entries)
  const seen = entries.filter((e) => marks.get(e.key)?.checked).length
  const lines: [string, string][] = [
    [
      '旧版',
      (options.names ? short(job.old.name, 300) + ' · ' : '') +
        job.old.count +
        ' 页，核对 ' +
        job.old.range,
    ],
    [
      '新版',
      (options.names ? short(job.next.name, 300) + ' · ' : '') +
        job.next.count +
        ' 页，核对 ' +
        job.next.range,
    ],
    [
      '对照',
      Object.entries(count)
        .map(([kind, n]) => terms[kind as Entry['shape']] + ' ' + n)
        .join(' · '),
    ],
    [
      '核对',
      entries.length +
        ' 项，已核 ' +
        seen +
        ' 项，配对待核 ' +
        entries.filter((e) => e.uncertain).length +
        ' 项',
    ],
    [
      '覆盖',
      '缺提取文字 ' +
        entries.filter((e) => e.noText).length +
        ' 项，读取受限 ' +
        entries.filter((e) => e.issues.length).length +
        ' 项。',
    ],
    [
      '画面',
      '按长边 ' +
        job.cap.edge +
        ' 像素取样核对可见画面。单页差异图使用更高分辨率，阈值和细小位移会影响显示。',
    ],
    ['说明', caution],
  ]
  if (options.snippets)
    lines.push(['摘录', '每页仅取第一处不同文字附近的短片段，增删页取页首。请用原页核对完整内容。'])
  const headers = [
    '序号',
    '旧页',
    '新页',
    '结果',
    '变化项目',
    '配对',
    '配对依据',
    '人工复核',
    '文字提示',
    '提取字数（旧 / 新）',
    '取样画面',
    '旧页尺寸与旋转',
    '新页尺寸与旋转',
    '限制',
  ]
  const widths = [8, 8, 8, 13, 24, 13, 33, 13, 21, 22, 17, 26, 26, 31]
  if (options.notes) {
    headers.push('复核备注')
    widths.push(45)
  }
  if (options.snippets) {
    headers.push('旧版摘录', '新版摘录')
    widths.push(45, 45)
  }
  const rows = entries.map((e, i) => {
    const review = marks.get(e.key)
    const row: (string | number)[] = [
      i + 1,
      e.a?.n ?? '',
      e.b?.n ?? '',
      terms[e.shape],
      changes(e).join('、'),
      !e.auto ? '手动' : e.uncertain ? '自动待核' : '自动',
      e.reason,
      review?.checked ? '已核' : '待核',
      e.tags.map((t) => kinds[t]).join('、'),
      (e.a ? String(e.a.text.length) : '—') + ' / ' + (e.b ? String(e.b.text.length) : '—'),
      !e.a || !e.b
        ? '单侧'
        : e.visible === 'same'
          ? '未见差异'
          : e.visible === 'different'
            ? '有变化'
            : '未读出',
      ...dimensions(e),
      [...e.issues, ...(e.noText ? ['无提取文字，核对画面'] : [])].join('。'),
    ]
    if (options.notes) row.push(field(review?.note ?? ''))
    if (options.snippets) row.push(...excerpts(e).map(field))
    return row
  })
  return { lines, headers, widths, rows }
}
export function asText(args: ExportArgs) {
  const { lines, headers, rows } = summary(args)
  const out = ['两版 PDF 对照 · 核对摘要', '', ...lines.map((r) => r.join('　'))]
  for (const row of rows) {
    out.push('', '〔 ' + row[0] + ' 〕旧 ' + (row[1] || '—') + ' → 新 ' + (row[2] || '—') + '　' + row[3])
    for (let i = 4; i < row.length; i++) if (row[i] !== '') out.push(headers[i] + '　' + row[i])
  }
  return new TextEncoder().encode('\uFEFF' + out.join('\r\n') + '\r\n')
}
