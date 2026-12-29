import { accepted, methods, roundNames, messageOf, roster, type Project, type Round } from './model'
import { phase, totals } from './counts'

export interface Sheet {
  title: string
  widths: number[]
  rows: (number | string)[][]
}
export type Publish = { notes: boolean; abstract: boolean }
const stamp = (value?: number) => (value ? new Date(value).toISOString() : '')
const join = (...fields: (string | undefined)[]) => fields.filter(Boolean).join(' · ')
export function workbookData(p: Project, options: Publish): Sheet[] {
  const t = totals(p),
    { a, b } = t
  const items: Sheet[] = []
  const add = (title: string, widths: number[], header: string[]) => {
    const sheet: Sheet = { title, widths, rows: [header] }
    items.push(sheet)
    return (...values: (number | string)[]) => {
      sheet.rows.push(values)
    }
  }
  const put = add('筛选概览', [28, 22, 80], ['统计项目', '数量或状态', '说明'])
  put('项目', p.pool.demo ? '教学演练' : t.complete ? '筛选已记录' : '筛选中', p.pool.name)
  put(
    '统计范围',
    p.pool.records.length,
    '题录以选入本轮的实际记录为起点。入库前可能已合并重复项，不能反推原始命中。',
  )
  put('来源批次', p.pool.batches.length, '来源名称和检索策略由使用者填写。')
  put('人工确认重复', t.duplicate.length, '仅移出本轮流程，不改动原文献库。')
  put('未核重复候选组', t.suspects, '同一记录可能出现在多个候选组，未确认前仍独立计数。')
  put('初筛范围', a.items.length, '每条保留题录计一次。')
  put('初筛已作判断', a.items.length - a.pending.length, '包含待核实和未决分歧。')
  put('未初筛', a.pending.length, '')
  put('初筛待核实', a.hold.length, '')
  put('初筛未决分歧', a.conflicts.length, '尚无共同结论，不计为排除或进入全文。')
  put('初筛排除', a.exclude.length, '')
  put('进入全文核对', b.items.length, '每条通过初筛的题录暂按一份报告计。')
  put('待查全文', b.pending.length, '尚未记录全文状态。')
  put('未获取全文', b.missing.length, '单独统计，不计入全文排除。')
  put('全文未决分歧', b.conflicts.length, '未决时单列，不归入已获取或未获取。')
  put('已获取并记录', t.retrieved, '根据用户判断记录，包含待核实。')
  put('全文待核实', b.hold.length, '')
  put('全文排除', b.exclude.length, '')
  put('纳入报告', b.pass.length, '明确纳入且已处理分歧。')
  put('报告未归组', t.unmapped, '可为一份报告填写多个研究标识。')
  put('关联研究', t.studies ?? '待归组', '仅按使用者填写的不同标识计数。请核实同一研究的多份报告。')
  put('核对', t.balanced ? '合计相符' : '请检查合计', '数字闭合不能代替研究判断或规范审查。')
  put('生成时间', stamp(Date.now()), '本表时间为 UTC，计数为导出时快照。')
  const audit = add('合计核对', [22, 14, 14, 14, 70], ['项目', '记录数', '分项和', '差额', '分项口径'])
  for (const check of t.checks)
    audit(check.name, check.actual, check.total, check.actual - check.total, check.parts)
  const rules = add(
    '标准与来源',
    [18, 32, 14, 20, 72, 18, 20, 18],
    ['编号', '项目', '选入数', '检索日期', '条件或检索说明', '来源形式', '文件原始项数', '非书目项数'],
  )
  const c = p.pool.protocol
  rules('', '研究问题', '', '', c.question)
  rules('', '纳入条件', '', '', c.include)
  rules('', '排除条件', '', '', c.exclude)
  rules('', '常用理由', '', '', c.reasons.join('\n'))
  rules('', '阅读高亮词', '', '', c.terms.join('、'))
  for (const s of p.pool.batches)
    rules(
      s.id,
      s.label,
      p.pool.records.filter((r) => r.batch === s.id).length,
      s.date,
      s.strategy,
      s.raw?.kind ?? (p.pool.demo ? '教学演练' : '文献库'),
      s.raw?.total ?? '',
      s.raw?.skipped ?? '',
    )
  const trace = add(
    '逐条判断',
    [
      13,
      11,
      20,
      54,
      34,
      10,
      36,
      36,
      18,
      25,
      25,
      38,
      25,
      38,
      28,
      25,
      18,
      38,
      ...(options.abstract ? [66] : []),
      ...(options.notes ? [48, 48] : []),
    ],
    [
      '编号',
      '来源',
      '当前状态',
      '题名',
      '作者',
      '年份',
      '出版物',
      'DOI 或网址',
      '题录提供方',
      '题录提示',
      '初筛结论',
      '初筛主要理由',
      '全文结论',
      '全文主要理由',
      '研究标识',
      '最后判断时间',
      '原文件序号',
      '本机全文定位',
      ...(options.abstract ? ['摘要'] : []),
      ...(options.notes ? ['初筛说明', '全文说明'] : []),
    ],
  )
  const excluded = add(
    '未获取与排除',
    [14, 18, 17, 45, 54, 35, 28],
    ['编号', '轮次', '结论', '主要理由', '题名', 'DOI 或网址', '判断时间'],
  )
  const duplicate = add(
    '重复记录',
    [12, 12, 44, 34, 13, 12, 44, 34, 30],
    ['重复编号', '来源', '重复题名', '重复 DOI', '保留编号', '来源', '保留题名', '保留 DOI', '标记时间'],
  )
  const acceptedReports = add(
    '纳入报告',
    [14, 12, 54, 32, 12, 44, 40, 30],
    ['编号', '来源', '题名', '作者', '年份', '出版物', 'DOI 或网址', '研究标识'],
  )
  const index = new Map(p.pool.records.map((r) => [r.code, r]))
  for (const r of p.pool.records) {
    const s = r.source,
      row = p.work.rows[r.code],
      d = row?.duplicate,
      base = [r.code, r.batch],
      authors = s.authors.join('；')
    const name = join(s.publication, s.publisher, s.volume, s.issue, s.pages)
    const locator = s.doi || s.url || ''
    const title = !d ? accepted(p, r.code, 'title').effective : undefined
    const full = title?.choice === 'pass' ? accepted(p, r.code, 'full').effective : undefined
    const study = full?.choice === 'include' ? row?.study || '' : ''
    trace(
      ...base,
      phase(p, r),
      s.title,
      authors,
      s.year || '',
      name,
      locator,
      s.provenance,
      s.flag === 'withdrawn' ? '关联撤稿信息' : s.flag === 'correction' ? '有关联更正' : '',
      title ? messageOf({ ...title, reason: '' }) : '',
      title?.reason || '',
      full ? messageOf({ ...full, reason: '' }) : '',
      full?.reason || '',
      study,
      stamp(full?.at || title?.at),
      r.ordinal ?? '',
      row?.pdf
        ? `${row.pdf.id ? '' : '待找回 · '}PDF 第 ${row.pdf.page} 页${row.pdf.anchor ? ' · ' + (row.pdf.anchor.layer === 'ocr' ? 'OCR ' : '文字 ') + '第 ' + (row.pdf.anchor.offset + 1) + ' 至 ' + (row.pdf.anchor.offset + row.pdf.anchor.length) + ' 字符' : ''}`
        : '',
      ...(options.abstract ? [s.abstract || ''] : []),
      ...(options.notes ? [title?.note || '', full?.note || ''] : []),
    )
    if (d) {
      const keep = index.get(d.keep)!
      duplicate(
        ...base,
        s.title,
        s.doi || '',
        d.keep,
        keep.batch,
        keep.source.title,
        keep.source.doi || '',
        stamp(d.at),
      )
    }
    if (title?.choice === 'exclude' || full?.choice === 'exclude' || full?.choice === 'missing') {
      const pick = full || title!
      excluded(
        r.code,
        full ? '全文核对' : '题摘初筛',
        pick.choice === 'missing' ? '未获取' : '排除',
        pick.reason,
        s.title,
        locator,
        stamp(pick.at),
      )
    }
    if (full?.choice === 'include')
      acceptedReports(...base, s.title, authors, s.year || '', name, locator, study)
  }
  const groups = add('研究归组', [38, 18, 65], ['研究标识', '关联报告数', '报告编号'])
  for (const [id, codes] of t.groups) groups(id, codes.length, codes.join('、'))
  const reasons = add('理由分布', [24, 52, 16], ['阶段', '主要理由', '记录数'])
  for (const [name, values] of [
    ['初筛排除', t.first],
    ['未获取全文', t.lost],
    ['全文排除', t.last],
  ] as const)
    for (const [reason, count] of values) reasons(name, reason, count)
  for (const round of ['title', 'full'] as Round[]) {
    const check = p.work.checks[round]
    if (!check) continue
    const review = add(
      roundNames[round] + '复核',
      [14, 24, 41, 41, 22, 26, 42, 25, 25, ...(options.notes ? [47, 47, 50] : [])],
      [
        '编号',
        '复核者代号',
        '主筛原始判断',
        '复核原始判断',
        '比对结果',
        '商定方式',
        '采用结论',
        '主筛时间',
        '复核时间',
        ...(options.notes ? ['主筛说明', '复核说明', '商定依据'] : []),
      ],
    )
    for (const r of roster(p, round)) {
      const v = accepted(p, r.code, round)
      review(
        r.code,
        check.reviewer,
        messageOf(v.own),
        messageOf(v.other),
        v.conflict ? '待处理分歧' : v.differs ? '分歧已处理' : '原判一致',
        v.final ? methods[v.final.method] : '',
        v.effective ? messageOf(v.effective) : '',
        stamp(v.own?.at),
        stamp(v.other?.at),
        ...(options.notes ? [v.own?.note || '', v.other?.note || '', v.final?.basis || ''] : []),
      )
    }
  }
  return items
}
