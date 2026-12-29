import type { StudioKind, StudioLocator } from '../studio/contract'
export type Track = 'campus' | 'monthly'
export type Exercise = { track: Track; items: string[]; correct: number[]; active?: number }
type Activity = {
  title: string
  guide: string
  work: number
  locator?: StudioLocator
  check: string
  options: string[]
  answer: number
  why: string
}
export type Practice = {
  title: string
  description: string
  goal: string
  kind: string
  files: { name: string; kind: StudioKind; label: string }[]
  steps: Activity[]
}

export const practice: Record<Track, Practice> = {
  campus: {
    title: '课堂观察与答辩',
    kind: '科研',
    description: '在表格里复算，从导师意见改到答辩图表。',
    goal: '使用两组模拟记录练习研究写作。四条时长记录用于描述离散程度，四周课堂回应记录用于说明参与率变化。两组数据不能当成同一样本。只描述材料支持的结果。',
    files: [
      { name: 'review-matrix.xlsx', kind: 'sheet', label: '两组课堂记录核对表' },
      { name: 'paper-review.docx', kind: 'document', label: '任务时长 · 导师返修稿' },
      { name: 'math-slides.pptx', kind: 'slides', label: '时长与离差 · 公式演练' },
      { name: 'thesis-defense.pptx', kind: 'slides', label: '四周参与率 · 答辩演示' },
    ],
    steps: [
      {
        title: '在计算表核对原始记录',
        guide: '打开「完成时长」表，查看甲到丁四条记录。回到「指标核对」，比较复算值与原报告。',
        work: 0,
        locator: { sheet: 3, row: 2 },
        check: '四条记录的平均完成时长是多少？',
        options: ['22 分钟', '24 分钟', '96 分钟'],
        answer: 1,
        why: '四条记录为 18、22、24、32 分钟。总时长 96 分钟，除以 4 得 24 分钟。',
      },
      {
        title: '核对导师意见与结论边界',
        guide: '在文稿「审阅」里展开一条意见。尝试回复，再从题目与结论检查是否扩大了论断范围。',
        work: 1,
        check: '仅依据这四条时长记录，可以报告什么？',
        options: ['这四条记录的用时差异', '全班任务完成率', '教学方法的因果效果'],
        answer: 0,
        why: '这里只观察到已记录的用时，未提供全班人数、缺交人数或可用于因果判断的对照条件。',
      },
      {
        title: '讲清楚离差的含义',
        guide: '查看公式演示，尝试在演讲者视图解释离差平方和。可在工作台加号菜单用「本机核算」复算。',
        work: 2,
        check: '四条记录相对均值的离差平方和是多少？',
        options: ['14', '96', '104'],
        answer: 2,
        why: '四个离差为 −6、−2、0、8 分钟，平方相加为 36 + 4 + 0 + 64 = 104 平方分钟。',
      },
      {
        title: '用另一组记录准备答辩',
        guide: '打开四周参与率演示的第 6 页，核对人数与分母。按演讲者模式讲一次，留意人次和人数的区别。',
        work: 3,
        locator: { slide: 6 },
        check: '从第一周的 60% 到第四周的 80%，增加了多少个百分点？',
        options: ['20 个百分点', '33.33 个百分点', '80 个百分点'],
        answer: 0,
        why: '首末两周都按 40 人计算，参与人数从 24 变为 32。比例相减得到 20 个百分点。四周共 115 人次，同一个人可以在多周出现。',
      },
    ],
  },
  monthly: {
    title: '服务站月报交付',
    kind: '办公',
    description: '核对三个月的明细，制作简报并控制交付范围。',
    goal: '依据三家服务站的模拟业务记录制作跨年月报。用实绩量合计除以目标量合计，区分差额与完成率。对外汇总不附明细，原因未知时注明待核对。',
    files: [
      { name: 'service-month.xlsx', kind: 'sheet', label: '服务记录与透视月报' },
      { name: 'service-brief.docx', kind: 'document', label: '业务简报与跟进事项' },
      { name: 'service-review.pptx', kind: 'slides', label: '月度回顾 · 三分钟汇报' },
    ],
    steps: [
      {
        title: '从完成率追到 6 条明细',
        guide: '切到「单位月报」，定位 E11。点「明细」查看 2025 年 12 月所有计入的目标量与实绩量。',
        work: 0,
        locator: { sheet: 2, row: 11 },
        check: '这 6 条明细的合计完成率应如何计算？',
        options: ['把各行百分数相加', '把各行百分数平均', '用 771 除以 785'],
        answer: 2,
        why: '目标量不同，应按同一范围汇总分子和分母。771 ÷ 785 约为 98.22%。',
      },
      {
        title: '检查交给负责人的简报',
        guide: '核对单月差额、三个月合计和跟进人员。在文稿里尝试增加一句说明，再打开并排写作检查预览。',
        work: 1,
        check: '三个月的实绩量合计比目标量少多少件？',
        options: ['14 件', '25 件', '32 件'],
        answer: 1,
        why: '三个月分别少 14、3、8 件，合计 25 件。各月目标合计 2,600 件，实绩合计 2,575 件。',
      },
      {
        title: '按图表讲出不同趋势',
        guide:
          '打开第 2 页，比较各月数量。将视图切到完成率趋势，观察最高实绩量与最高完成率是否在同一个月。',
        work: 2,
        locator: { slide: 2 },
        check: '哪一个月的完成率最高？',
        options: ['2026 年 1 月', '2026 年 2 月', '2025 年 12 月'],
        answer: 0,
        why: '2026 年 1 月最接近当月目标，完成率约 99.65%。2 月实绩量虽最高，完成率约 99.16%。',
      },
      {
        title: '向外部读者交付汇总',
        guide: '回到工作簿，点「刷新」核对预览。在确认范围后导出一份无明细的普通数值工作表。',
        work: 0,
        locator: { sheet: 2, row: 11 },
        check: '如果只想把汇总表发给同事，该如何选择？',
        options: ['导出整本工作簿', '仅导出报表', '导出灵元作品包'],
        answer: 1,
        why: '「仅导出报表」只带走普通数值汇总表。整本工作簿和可编辑作品包都包含明细，分享前还需核对组名和汇总内容。',
      },
    ],
  },
}
