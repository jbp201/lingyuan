import type { StationSnapshot } from '../engine'
import { writeBookSheet } from './export'
import { billLabels, type Ledger, type Observation } from './review-billing'
import { converted, instant, quotaUnit } from './review-format'
import { exclusions, type LocalReview } from './review-samples'
import {
  daily,
  groupBy,
  projectsFor,
  type Cohort,
  type Group,
  type Stats,
  type Alignment,
} from './review-stats'

export type ReviewView = {
  local: LocalReview
  model: string
  project: string
  task: string
  rows: Observation[]
  groups: Group[]
  cohort?: Cohort
  ledger?: Ledger
  limits?: Alignment
}

/** Build a values-only aggregate. None of the request ids, token names,
 * project ids, thread ids or source records are written to this workbook. */
export async function reviewWorkbook(
  site: StationSnapshot | undefined,
  view: ReviewView,
  names = false,
  includeDays = false,
) {
  if (!view.rows.length) throw new Error('没有可导出的最终答复。')
  const { local, model, project, task, rows, groups, cohort, ledger } = view
  const XLSX = await import('exceljs')
  const book = new XLSX.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'
  book.title = '灵元 · 方案复盘'
  const unit = quotaUnit(site)
  const omitted = (Object.keys(exclusions) as Array<keyof typeof exclusions>).map((key) => [
    exclusions[key],
    local.excluded[key],
  ])
  const billRows = Array.from(
    groupBy(rows, (r) => r.bill),
    ([, items]) => [billLabels[items[0].bill], items.length],
  )
  writeBookSheet(book, {
    title: '范围与口径',
    headers: ['项目', '范围或说明'],
    width: [29, 84],
    rows: [
      ['本机期间', instant(local.range.from * 1000) + ' 至 ' + instant(local.range.to * 1000)],
      ['请求模型', model],
      ['任务筛选', task || '全部任务类型'],
      ['项目筛选', !project ? '全部项目' : names ? rows[0].projectName : '限定单个项目范围（已隐藏名称）'],
      ['当前筛选样本', rows.length],
      ['当前筛选没有返回用量', rows.filter((r) => r.noUsage).length],
      ['当前筛选无有效时长', rows.filter((r) => r.duration === undefined).length],
      ['期间站点回执轮数', local.station],
      ['其中可核实最终答复', local.samples.length],
      ...omitted,
      ['统计范围', '只统计本站当前账号的本机原任务，每个已完成任务取最后一轮。不由留存记录推断成功率。'],
      [
        '响应耗时',
        '最后一轮提交请求到接收结束，单位毫秒，含网络和上游处理。未计入之前的本地工具和审批时间。',
      ],
      ['分布', '偶数个样本的中位数取中央两项均值。P90 按升序取第 ⌈0.9 × 有效数⌉ 项。少于 10 项留空。'],
      ['缺失', '时长、输入、输出只统计正值。历史记录中的 0 与未报可能无法区分。空白不代表零。'],
      [
        '缓存',
        '仅加总可确认的正缓存量，除以缓存未冲突记录的已知输入量。部分缓存不明时是下限。没有正值时留空。',
      ],
      ['查账截止', ledger ? instant(ledger.range.to * 1000) : '未查账'],
      [
        '实扣口径',
        ledger
          ? '按唯一请求编号、模型和分组核对。仅计明确返回额度的对应消费，不统计同号退款、错误及冲突项。'
          : '未使用站点消费金额。所有实扣栏留空。',
      ],
      ['实扣单位', unit],
      ...(ledger && unit !== '原始额度' && site
        ? [['当前站点换算', '原始额度 ÷ ' + site.quotaPerUnit + ' × ' + site.exchangeRate]]
        : []),
      ...billRows,
      [
        '同档对照',
        cohort
          ? '只导出当前选中的共同档位。条件相近仍可能存在提示内容、日期、网络和上游差异。'
          : '当前没有选中共同档位。',
      ],
      ...(cohort && view.limits
        ? [
            [
              '对照附加条件',
              (view.limits.chargedOnly ? '仅看核对实扣的样本。' : '不限定扣费状态。') +
                (view.limits.datesOnly ? '仅看共同日期。' : '不限定共同日期。') +
                '两组有 ' +
                view.limits.shared +
                ' 个共同日期。',
            ],
          ]
        : []),
      ['项目名称', names ? '已包含本机项目名称。' : '本文件使用项目代号，不含项目名称。'],
      ...(cohort && includeDays
        ? [['逐日汇总', '仅按当前同档条件汇总有记录的日期。某侧没有记录时显示 0 条，耗时与扣费留空。']]
        : []),
    ],
  })
  const metrics = (group: string, s: Stats) => [
    group,
    s.count,
    s.time.count,
    s.time.median ?? null,
    s.time.p90 ?? null,
    s.input.count,
    s.input.median ?? null,
    s.input.p90 ?? null,
    s.input.count ? s.input.sum : null,
    s.output.count,
    s.output.median ?? null,
    s.output.p90 ?? null,
    s.output.count ? s.output.sum : null,
    s.cache.hits,
    s.cache.missing,
    s.cache.invalid,
    s.cache.hits ? s.cache.tokens : null,
    s.cache.denominator || null,
    s.cache.share ?? null,
    s.cache.hits ? (s.cache.partial ? '下限' : '已确认输入范围内') : '无正值',
    ledger ? s.charge.count : null,
    converted(site, s.charge.median) ?? null,
    s.charge.median ?? null,
    s.noUsage,
    s.count - s.time.count,
    s.count - s.input.count,
    s.count - s.output.count,
  ]
  const headers = [
    '分组',
    '样本数',
    '有效耗时数',
    '耗时中位 ms',
    'P90 耗时 ms',
    '有效输入数',
    '输入中位',
    '输入 P90',
    '已知输入合计',
    '有效输出数',
    '输出中位',
    '输出 P90',
    '已知输出合计',
    '缓存正值记录',
    '缓存 0 或未报',
    '缓存异常记录',
    '确认缓存量',
    '计算占比的输入',
    '可确认缓存占比',
    '占比口径',
    '实扣有效数',
    '实扣中位（' + unit + '）',
    '中位原始额度',
    '未返回用量',
    '无有效时长',
    '输入 0 或未报',
    '输出 0 或未报',
  ]
  writeBookSheet(book, {
    title: '分组全貌',
    headers,
    rows: groups.map((group) => metrics(group.name, group.stats)),
    width: [30, ...Array(20).fill(19), 26, 21],
    percent: [18],
    money: [21],
  })
  if (cohort)
    writeBookSheet(book, {
      title: '当前同档对照',
      headers: ['回执模型标识', '任务类型', '输入档位', '输出档位', '缓存记录', ...headers],
      rows: [cohort.left, cohort.right].map((group) => [
        cohort.receiptModel,
        cohort.task,
        cohort.input,
        cohort.output,
        cohort.cache,
        ...metrics(group.name, group.stats),
      ]),
      width: [34, 25, 23, 23, 22, 28, ...Array(20).fill(19), 26, 21],
      percent: [23],
      money: [26],
    })
  if (cohort && includeDays) {
    const names = [cohort.left.name, cohort.right.name]
    writeBookSheet(book, {
      title: '同档逐日汇总',
      headers: [
        '日期（本机）',
        '分组',
        '样本数',
        '耗时中位 ms',
        'P90 耗时 ms',
        '输入中位',
        '输出中位',
        '实扣有效数',
        '实扣中位（' + unit + '）',
        '中位原始额度',
      ],
      rows: daily(cohort).flatMap((day) =>
        day.values.map((s, i) => [
          day.day,
          names[i],
          s.count,
          s.time.median ?? null,
          s.time.p90 ?? null,
          s.input.median ?? null,
          s.output.median ?? null,
          ledger ? s.charge.count : null,
          converted(site, s.charge.median) ?? null,
          s.charge.median ?? null,
        ]),
      ),
      width: [22, 30, 14, 18, 18, 18, 18, 18, 24, 20],
      money: [8],
    })
  }
  writeBookSheet(book, {
    title: '项目使用',
    headers: ['项目', '样本数', '使用分组数', '常用分组', '各常用组样本数'],
    rows: projectsFor(rows).map((item, i) => [
      names
        ? item.name
        : item.key === 'none' || item.key === 'missing'
          ? item.name
          : '项目 ' + String(i + 1).padStart(2, '0'),
      item.count,
      item.groups,
      item.frequent.join('、'),
      item.frequency,
    ]),
    width: [36, 15, 16, 50, 22],
  })
  return new Uint8Array(await book.xlsx.writeBuffer())
}
