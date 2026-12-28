import { blankPaper } from './model'
import { reviewExample } from './documents/review/example'
import { layoutOf } from './documents/layout'
import { workbookFromText } from './sheets/delimited'
import { deckFromText } from './slides/outline'
import type { StudioTemplate } from './templates'
import { presentationTemplates } from './slides/samples'

export const moreTemplates: StudioTemplate[] = [
  {
    id: 'proposal',
    kind: 'document',
    title: '研究生开题报告',
    hint: '带独立封面与自动目录',
    create: () => {
      const paper = blankPaper(
        `# 课题名称

## 1 研究背景与问题

### 1.1 研究背景

### 1.2 核心概念与研究对象

### 1.3 拟解决的问题

## 2 国内外研究现状

### 2.1 已有证据

### 2.2 分歧与研究不足

## 3 研究设计

### 3.1 数据来源与授权

### 3.2 研究方法及评价指标

### 3.3 数据质量与不确定性

## 4 可行性分析

| 关键环节 | 已具备条件 | 待解决问题 | 替代方案 |
| --- | --- | --- | --- |
| 数据获取 | | | |
| 数据分析 | | | |

## 5 时间安排与预期成果

| 阶段 | 时间 | 交付成果 |
| --- | --- | --- |
| 文献与方案 | | |
| 实施与分析 | | |
| 论文与答辩 | | |
`,
        'paper',
      )
      paper.layout = { ...layoutOf(paper), cover: true, contents: true, category: '研究生开题报告' }
      return paper
    },
  },
  {
    id: 'academic-review',
    kind: 'document',
    title: '公式与导师审阅演练',
    hint: '模拟课堂数据、数学公式、脚注、可采纳的批注与前一稿',
    create: reviewExample,
  },
  ...presentationTemplates,
  {
    id: 'response',
    kind: 'document',
    title: '审稿意见逐条回复',
    hint: '对应评审编号与修改位置',
    create: () =>
      blankPaper(`# 审稿意见回复

**稿件编号**　　

**论文题目**　　

感谢编辑与审稿人对稿件的审阅。以下按原编号逐条列出处理情况。

## 审稿人 1

### 意见 1.1

> 粘贴评审意见原文

**回复**

**依据及具体改动**

**定位**　修订稿第　页第　行

### 意见 1.2

> 粘贴评审意见原文

**回复**

**依据及具体改动**

**定位**　修订稿第　页第　行

## 修改核对表

| 编号 | 处理状态 | 对应页码 | 核对人 |
| --- | --- | --- | --- |
| 1.1 | 待处理 | | |
| 1.2 | 待处理 | | |
`),
  },
  {
    id: 'reading',
    kind: 'document',
    title: '文献精读笔记',
    hint: '分离作者结论和个人判断',
    create: () =>
      blankPaper(`# 题名

## 研究问题

## 样本与方法

| 要素 | 原文依据 | 页码 |
| --- | --- | --- |
| 样本来源 | | |
| 测量方法 | | |
| 核心指标 | | |

## 关键证据与作者结论

## 我的理解和疑问

## 可以复用的内容

## 需要进一步核查的资料
`),
  },
  {
    id: 'notice-doc',
    kind: 'document',
    title: '分组汇报通知书',
    hint: '与名单批量通知模板配套',
    create: () =>
      blankPaper(
        `# 分组汇报通知书

{{姓名}} 同学：

请按以下安排参加本次分组汇报。

| 项目 | 安排 |
| --- | --- |
| 汇报组别 | {{组别}} |
| 汇报时间 | {{时间}} |
| 汇报地点 | {{地点}} |

请提前 10 分钟到场，并提前备份演示材料。如有时间冲突，请及时联系组长。

## 签收回执

姓名：{{姓名}}　　　　　　　签收日期：
`,
        'memo',
      ),
  },
  {
    id: 'review-grid',
    kind: 'sheet',
    title: '研究证据矩阵',
    hint: '研究方法、证据及局限',
    create: () =>
      workbookFromText(
        '题名\t作者与年份\t研究问题\t研究设计\t样本\t条件与变量\t主要发现\t局限\t原文位置\tDOI\t阅读状态',
      ),
  },
  {
    id: 'grades',
    kind: 'sheet',
    title: '课程成绩与通知',
    hint: '示例数据 · 加权成绩与通知',
    create: () => {
      const book = workbookFromText(
        '姓名\t平时成绩\t期末成绩\t综合成绩\t结果\n同学甲\t88\t91\t=ROUND(B2*0.4+C2*0.6,1)\t=IF(D2>=60,"通过","待复核")\n同学乙\t72\t79\t=ROUND(B3*0.4+C3*0.6,1)\t=IF(D3>=60,"通过","待复核")',
      )
      book.sheets[0].message =
        '{{姓名}}，你好！本次课程的综合成绩为 {{综合成绩}}，结果为 {{结果}}。如需复核，请联系课程负责人。'
      return book
    },
  },
  {
    id: 'plan',
    kind: 'sheet',
    title: '项目进度台账',
    hint: '任务分工、交期与完成情况',
    create: () =>
      workbookFromText(
        '任务\t负责人\t阶段\t开始日期\t交付日期\t计划工时\t实际工时\t剩余工时\t交付物\t状态\n需求确认\t\t计划\t\t\t8\t4\t=F2-G2\t记录表\t进行中\n方案提交\t\t实施\t\t\t16\t0\t=F3-G3\t初稿\t待开始\n总计\t\t\t\t\t=SUM(F2:F3)\t=SUM(G2:G3)\t=SUM(H2:H3)',
      ),
  },
  {
    id: 'lab-meeting',
    kind: 'slides',
    title: '课题组周报',
    hint: '本周证据、阻塞项与下周计划',
    create: () =>
      deckFromText(`# 课题组周报
阶段进度与待讨论问题

## 本周目标
上次会议确定的任务
当前完成情况
> 讲者备注：先报告实际进度，再介绍判断依据。

## 证据与结果
数据或文献来源
核心观察
尚不确定的地方

## 准备讨论的两个问题
目前尝试的方案
已有证据支持哪种判断
希望获得的反馈

## 下周安排
优先级最高的任务
可交付成果与时间点`),
  },
  {
    id: 'retrospective',
    kind: 'slides',
    title: '项目复盘汇报',
    hint: '目标、差距、反思与行动',
    create: () => {
      const deck = deckFromText(`# 项目复盘
回顾关键决策与实际效果

## 预期与实际
最初目标
资源和排期假设
实际结果
可核对的交付证据

## 偏差与原因
事实与观察
可能原因
仍需核实的假设

## 下一步行动
明确后续行动
确定责任人与完成日期
约定复查方式`)
      deck.theme = 'ocean'
      deck.slides[1].layout = 'compare'
      return deck
    },
  },
]
