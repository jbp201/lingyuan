import { blankPaper, type Deck } from '../studio/model'
import { monthlyReport } from '../studio/sheets/pivot-template'

/** Generate each product from the same synthetic records once. After creation they are independent works. */
export function serviceLesson() {
  const workbook = monthlyReport()
  const detail = workbook.sheets[0].rows.slice(1).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row[0]))
  const months = [...new Set(detail.map((row) => row[0].slice(0, 7)))]
  const summarize = (label: string, rows: string[][]) => {
    const target = rows.reduce((sum, row) => sum + Number(row[3]), 0)
    const actual = rows.reduce((sum, row) => sum + Number(row[4]), 0)
    return {
      label,
      target,
      actual,
      diff: actual - target,
      rate: ((actual / target) * 100).toFixed(2) + '%',
    }
  }
  const byMonth = months.map((month) =>
    summarize(
      month,
      detail.filter((row) => row[0].startsWith(month)),
    ),
  )
  const overall = summarize('三个月合计', detail)
  const heading = '服务站月度业务简报'
  const source = '模拟数据 · 业务明细 18 行 · 2025 年 12 月至 2026 年 2 月'
  const table = [
    '|期间|目标量|实绩量|差额|完成率|',
    '|---|---:|---:|---:|---:|',
    ...[...byMonth, overall].map(
      (row) => '|' + [row.label, row.target, row.actual, row.diff, row.rate].join('|') + '|',
    ),
  ].join('\n')
  const doc = blankPaper(
    [
      '# ' + heading,
      source,
      '## 本期概况',
      '三个月内，三家服务站合计完成 ' +
        overall.actual +
        ' 件，目标为 ' +
        overall.target +
        ' 件。差额为 ' +
        overall.diff +
        ' 件，合计完成率 ' +
        overall.rate +
        '。本表将受理与回访两项业务按件数相加，不代表独立服务人数。',
      table,
      '口径说明　差额 = 实绩量 − 目标量。完成率 = 同一范围的实绩量合计 ÷ 目标量合计。各月的目标并不相同。',
      '## 需要进一步核对的事项',
      '2 月实绩量高于 1 月，完成率却略低。先复核各单位目标和数据完整性，再讨论原因。现有记录无法确认人员配置或渠道变化是否影响了结果。',
      '- 统计岗核对目标口径，记录原始表格所在行与更正理由。\n- 业务岗核对受理与回访数量，解释尚未确认的差额。\n- 汇报人对照刷新后的结果更新演示页，复核后只向外部读者交付汇总表。',
      '## 交付前',
      '工作簿可从明细重新计算。本简报和演示按创建时的数据生成，修改明细后请重新核对文稿与图表。正式使用时替换全部模拟记录。',
    ].join('\n\n'),
  )
  const deck: Deck = {
    kind: 'slides',
    active: 0,
    theme: 'business',
    goalSeconds: 180,
    slides: [
      {
        layout: 'cover',
        kicker: '三分钟业务回顾',
        title: '服务站月度回顾',
        body: '三家服务站的目标量、实绩量与完成率',
        source,
        notes: '用一句话说明时间范围及统计单位。这里是三个月的练习记录。',
      },
      {
        layout: 'bars',
        kicker: '工作量',
        title: '目标和实绩都在上升',
        body: [
          '期间\t目标量\t实绩量',
          ...byMonth.map((v) => [v.label, v.target, v.actual].join('\t')),
        ].join('\n'),
        source,
        notes: '实绩量从 771 件增至 947 件，同时每月目标也在提高。',
      },
      {
        layout: 'line',
        kicker: '完成率',
        title: '1 月离当月目标最近',
        body: ['期间\t完成率', ...byMonth.map((v) => [v.label, v.rate].join('\t'))].join('\n'),
        source,
        notes: '2 月完成量最高，1 月完成率最高。两者采用的分母不同。',
      },
      {
        layout: 'metrics',
        kicker: '合计核对',
        title: '三个月总体进度',
        body:
          '合计目标：' +
          overall.target +
          ' 件｜三个月的目标量相加\n实际完成：' +
          overall.actual +
          ' 件｜统计受理和回访总件数\n完成率：' +
          overall.rate +
          '｜实绩量合计除以目标量合计',
        source,
        notes: '展示完成率前统一口径，不用三个百分数的平均数代替总比值。',
      },
      {
        layout: 'closing',
        kicker: '下一步',
        title: '先核对，再解释差异',
        body: '统计岗｜核对目标口径和更正记录\n业务岗｜回查缺口较大的明细行\n汇报人｜更新简报，仅对外提供汇总',
        source,
        notes: '明确哪些信息还不能从当前台账中得到。',
      },
    ],
  }
  return [workbook, doc, deck]
}
