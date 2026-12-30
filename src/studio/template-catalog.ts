import { blankPaper, type Workbook } from './model'
import { maxRows } from './sheets/delimited'
import { templates, type StudioTemplate } from './templates'
import { moreTemplates } from './more-templates'

/** Lessons keep their original factories. Build working sheets without
 * copying any names, observations, cached results or pivot reports. */
function book(name: string, rows: string[][], message?: string): Workbook {
  return { kind: 'sheet', active: 0, sheets: [{ name, rows, ...(message ? { message } : {}) }] }
}
type Slots = { initial: number; maximum: number; total: boolean; make: (count: number) => Workbook }
type Option = StudioTemplate & { slots?: Slots }
type Version = Pick<Option, 'create' | 'hint' | 'slots'> & { title?: string }
function reserve(initial: number, build: (count: number) => Workbook, total = true) {
  const maximum = maxRows - 1 - Number(total)
  function make(n: number) {
    if (!Number.isInteger(n) || n < 1 || n > maximum) throw Error('请核对明细行数。')
    return build(n)
  }
  return { slots: { initial, maximum, total, make }, create: () => make(initial) }
}
function total(column: string, last: number) {
  const range = column + '2:' + column + last
  return `=IF(COUNT(${range})=0,"",SUM(${range}))`
}
function whenReady(a: string, b: string, row: number, calculation: string) {
  return `=IF(COUNT(${a}${row}:${b}${row})<2,"",${calculation})`
}
function budget(count: number) {
  const rows = [['科目', '预算', '已用', '可用余额', '执行率 (%)']]
  for (let n = 2; n <= count + 2; n++) {
    const last = n === count + 2
    rows.push([
      last ? '总计' : '',
      last ? total('B', n - 1) : '',
      last ? total('C', n - 1) : '',
      whenReady('B', 'C', n, `B${n}-C${n}`),
      whenReady('B', 'C', n, `IFERROR(ROUND(C${n}/B${n}*100,1),"")`),
    ])
  }
  return book('项目预算', rows)
}
function grades(count: number) {
  const rows = [['姓名', '平时成绩', '期末成绩', '综合成绩', '结果']]
  for (let n = 2; n <= count + 1; n++) {
    rows.push([
      '',
      '',
      '',
      whenReady('B', 'C', n, `ROUND(B${n}*0.4+C${n}*0.6,1)`),
      whenReady('B', 'C', n, `IF(D${n}>=60,"通过","待复核")`),
    ])
  }
  return book(
    '课程成绩',
    rows,
    '{{姓名}}，你好！本次课程的综合成绩为 {{综合成绩}}，结果为 {{结果}}。如需复核，请联系课程负责人。',
  )
}
function schedule(count: number) {
  const rows = [
    [
      '任务',
      '负责人',
      '阶段',
      '开始日期',
      '交付日期',
      '计划工时',
      '实际工时',
      '剩余工时',
      '交付物',
      '状态',
    ],
  ]
  for (let n = 2; n <= count + 2; n++) {
    const last = n === count + 2
    rows.push([
      last ? '总计' : '',
      '',
      '',
      '',
      '',
      last ? total('F', n - 1) : '',
      last ? total('G', n - 1) : '',
      whenReady('F', 'G', n, `F${n}-G${n}`),
      '',
      '',
    ])
  }
  return book('项目进度', rows)
}
function monthly(count: number) {
  const rows = [['业务日期', '单位', '指标', '目标量', '实绩量', '渠道', '完成率']]
  const percentFormats: Record<string, string> = {}
  for (let n = 2; n <= count + 2; n++) {
    const last = n === count + 2
    rows.push([
      last ? '总计' : '',
      '',
      '',
      last ? total('D', n - 1) : '',
      last ? total('E', n - 1) : '',
      '',
      whenReady('D', 'E', n, `IFERROR(E${n}/D${n},"")`),
    ])
    percentFormats['G' + n] = '0.00%'
  }
  return {
    kind: 'sheet',
    active: 0,
    sheets: [{ name: '业务明细', rows, percentFormats }],
  } satisfies Workbook
}
const work: Record<string, Version> = {
  thesis: {
    hint: '论文结构、章节与致谢',
    create: () =>
      blankPaper(
        '# 论文题目\n\n## 摘要\n\n**关键词**\n\n## 1 绪论\n\n### 1.1 研究背景与意义\n\n### 1.2 研究问题\n\n## 2 文献综述\n\n## 3 研究设计\n\n### 3.1 数据来源与样本选择\n\n### 3.2 分析方法与局限\n\n## 4 研究结果\n\n## 5 讨论与结论\n\n## 致谢\n',
        'paper',
      ),
  },
  budget: { hint: '填写预算与已用金额后计算余额和执行率。', ...reserve(8, budget) },
  grades: {
    hint: '平时 40%，期末 60%，综合成绩满 60 分通过。请按课程要求核对公式。',
    ...reserve(30, grades, false),
  },
  notice: {
    hint: '填写名单后使用「批量通知」。',
    create: () =>
      book(
        '通知名单',
        [['姓名', '组别', '时间', '地点']],
        '{{姓名}}，你好！\n{{组别}}的汇报将于{{时间}}在{{地点}}举行。',
      ),
  },
  plan: { hint: '根据计划工时和实际工时计算剩余工时。', ...reserve(10, schedule) },
  'unit-monthly': {
    title: '单位月报明细',
    hint: '按单位和指标录入后，可用「透视报表」按月汇总。',
    ...reserve(12, monthly),
  },
}
const examplesOnly = new Set(['academic-review', 'defense-academic', 'business-review'])
const originals = [...moreTemplates, ...templates]

// Keep the original identifiers for the two versions of the same template.
export const catalog: { work: Option[]; samples: Option[] } = {
  work: originals
    .filter((t) => !examplesOnly.has(t.id))
    .map((t) => (work[t.id] ? { ...t, ...work[t.id] } : t)),
  samples: originals.filter((t) => examplesOnly.has(t.id) || work[t.id]),
}
