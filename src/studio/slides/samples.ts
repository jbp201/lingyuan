import type { Deck, Slide } from '../model'
import type { StudioTemplate } from '../templates'

const academic = '模拟课堂记录 · 仅供格式演练'
const business = '模拟经营台账 · 金额单位为万元'
const sample = (theme: Deck['theme'], slides: Slide[]): Deck => ({
  kind: 'slides',
  theme,
  active: 0,
  slides,
  goalSeconds: theme === 'campus' ? 600 : 480,
})

export function defense(): Deck {
  return sample('campus', [
    {
      layout: 'cover',
      kicker: '学位论文答辩',
      title: '课堂反馈与学习参与',
      body: '基于四周课堂观察的描述性分析',
      source: academic,
      notes: '本演示提供一组完整的模拟记录，便于练习讲解研究方法和不确定性。正式答辩前替换题目和全部数据。',
    },
    {
      layout: 'compare',
      kicker: '研究问题',
      title: '怎样记录课堂参与？',
      body: '观察对象\n同一课程的 40 名学生\n连续四周，每人每周一次记录\n参与标准\n提交一次有效课堂回应\n同一周多次提交仅计一次',
      build: 'each',
      source: academic,
      notes: '先说明观察对象，再给出可复核的参与标准。',
    },
    {
      layout: 'steps',
      kicker: '方法',
      title: '从课堂记录到周参与率',
      body: '整理记录｜按周汇总有效回应\n合并重复｜同一人每周计一次\n核对分母｜每周固定 40 人\n计算比例｜回应人数除以 40',
      build: 'each',
      source: academic,
      notes: '若实际班级名单变动，需要按有效名单重新计算每周分母。',
    },
    {
      layout: 'section',
      kicker: '研究发现',
      title: '参与记录的变化',
      body: '先看趋势，再回到每周人数核对。',
      source: academic,
      notes: '',
    },
    {
      layout: 'line',
      kicker: '主要结果',
      title: '周参与率从 60% 升至 80%',
      body: '观察周\t参与率\n第 1 周\t60%\n第 2 周\t70%\n第 3 周\t77.5%\n第 4 周\t80%',
      source: academic,
      notes: '首末相差 20 个百分点。不要将百分点误写为相对增长率。',
    },
    {
      layout: 'table',
      kicker: '数据核查',
      title: '每周分母相同，便于比较',
      body: '观察周\t回应人数\t未回应人数\t参与率\n第 1 周\t24\t16\t60%\n第 2 周\t28\t12\t70%\n第 3 周\t31\t9\t77.5%\n第 4 周\t32\t8\t80%',
      source: academic,
      notes: '可现场说明第一周的计算。24 人除以 40 人为 60%。',
    },
    {
      layout: 'metrics',
      kicker: '结果摘要',
      title: '四周共记录 115 个参与人次',
      body: '观察对象：40 人｜同一课堂样本\n参与人次：115｜按学生和周计数\n首末差值：20｜单位为百分点',
      source: academic,
      build: 'each',
      notes: '参与人次和人数不同。四周回应人数之和为 115。',
    },
    {
      layout: 'closing',
      kicker: '讨论与局限',
      title: '结论与下一步',
      body: '结论边界｜本组记录描述了四周内的参与变化。\n解释限制｜任务难度和时间安排也可能影响参与。\n后续研究｜扩大课程样本，核对长期变化。',
      source: academic,
      build: 'each',
      notes: '本示例没有对照组，不能据此主张反馈产生了因果效果。感谢各位老师。',
    },
  ])
}

export function operations(): Deck {
  return sample('business', [
    {
      layout: 'cover',
      kicker: '半年度经营回顾',
      title: '交付表现与下半年计划',
      body: '目标达成　/　区域差异　/　行动跟进',
      source: business,
      notes: '所有数值均为模拟数据，用于学习汇报结构，正式使用时请替换。',
    },
    {
      layout: 'metrics',
      kicker: '管理摘要',
      title: '上半年交付额达到计划值',
      body: '累计交付：600｜单位为万元\n计划达成：100%｜实际交付除以计划\n第二季度：341｜较第一季度增加 82 万元',
      source: business,
      build: 'each',
      notes: '第一季度实际交付 259 万元，第二季度 341 万元。',
    },
    {
      layout: 'columns',
      kicker: '月度表现',
      title: '六个月的计划与实际交付',
      body: '月份\t计划\t实际\n1 月\t80\t72\n2 月\t85\t86\n3 月\t95\t101\n4 月\t100\t98\n5 月\t110\t112\n6 月\t130\t131',
      source: business,
      notes: '先指出 1 月和 4 月低于计划，其他月份的超额部分弥补了差额。',
    },
    {
      layout: 'bars',
      kicker: '区域复盘',
      title: '整体达标，区域间仍有差异',
      body: '区域\t实际减计划\n华东\t15\n华南\t8\n华北\t-11\n西部\t-12',
      source: business,
      notes: '四个区域的差额合计为零，区域表现方向不同。',
    },
    {
      layout: 'table',
      kicker: '口径说明',
      title: '按季度核对交付金额',
      body: '期间\t计划\t实际\t差额\n第一季度\t260\t259\t-1\n第二季度\t340\t341\t1\n上半年\t600\t600\t0',
      source: business,
      notes: '这里的差额指实际交付减去计划交付。',
    },
    {
      layout: 'steps',
      kicker: '行动安排',
      title: '从偏差分析到行动复核',
      body: '第 1 周｜核对订单与验收日期\n第 2 周｜访谈区域负责人\n第 3 周｜明确改进动作和分工\n第 4 周｜复核交付进展',
      source: '演练用计划 · 请替换节点与负责人',
      build: 'each',
      notes: '为每一步确定可追踪的负责人和产出。',
    },
    {
      layout: 'closing',
      kicker: '决策事项',
      title: '待确认事项',
      body: '指标口径｜统一验收日期与交付金额口径。\n资源安排｜确认各区域复核负责人。\n下一次复盘｜在四周后对照结果与最新记录。',
      source: '演练用计划',
      notes: '请在会议结束前确认每个行动项。',
      build: 'each',
    },
  ])
}

export const presentationTemplates: StudioTemplate[] = [
  {
    id: 'defense-academic',
    title: '毕业答辩 · 学院蓝',
    kind: 'slides',
    hint: '八页模拟课堂研究，含流程、趋势、表格与答辩讲稿',
    create: defense,
  },
  {
    id: 'business-review',
    title: '经营汇报 · 深墨绿',
    kind: 'slides',
    hint: '七页经营复盘，含双系列柱图、正负条图与行动步骤',
    create: operations,
  },
]
