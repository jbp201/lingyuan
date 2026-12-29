import { blankPaper, type AuthoringKind, type StudioContent } from './model'
import { workbookFromText } from './sheets/delimited'
import { monthlyReport } from './sheets/pivot-template'
import { deckFromText } from './slides/outline'

export interface StudioTemplate {
  id: string
  kind: AuthoringKind
  title: string
  hint: string
  create: () => StudioContent
}

export const templates: StudioTemplate[] = [
  {
    id: 'thesis',
    title: '学位论文初稿',
    kind: 'document',
    hint: '摘要、正文与参考文献',
    create: () =>
      blankPaper(
        `# 论文题目

## 摘要

研究要回答什么问题？简述研究设计、主要结果和贡献。

**关键词**　关键词一；关键词二；关键词三

## 1 绪论

### 1.1 研究背景与意义

### 1.2 研究问题

## 2 文献综述

在引用面板选择已有文献并插入。文末列表会按引用顺序更新。

## 3 研究设计

### 3.1 数据来源与样本选择

### 3.2 分析方法与局限

## 4 研究结果

## 5 讨论与结论

## 致谢
`,
        'paper',
      ),
  },
  {
    id: 'meeting',
    title: '会议纪要',
    kind: 'document',
    hint: '议题、决议与责任分工',
    create: () =>
      blankPaper(
        `# 会议纪要

**日期**　　**参会人**　　**记录人**

## 会议目标

## 讨论与决议

- 议题一
- 议题二

## 行动项

| 任务 | 负责人 | 截止日期 | 状态 |
| --- | --- | --- | --- |
| | | | 待开始 |

## 待确认问题
`,
        'memo',
      ),
  },
  {
    id: 'budget',
    title: '项目预算跟踪',
    kind: 'sheet',
    hint: '自动计算余额与执行率',
    create: () =>
      workbookFromText(
        '科目\t预算\t已用\t可用余额\t执行率 (%)\n资料费\t5000\t1250\t=B2-C2\t=IFERROR(ROUND(C2/B2*100,1),0)\n差旅费\t12000\t3600\t=B3-C3\t=IFERROR(ROUND(C3/B3*100,1),0)\n材料费\t3000\t2180\t=B4-C4\t=IFERROR(ROUND(C4/B4*100,1),0)\n总计\t=SUM(B2:B4)\t=SUM(C2:C4)\t=SUM(D2:D4)\t=IFERROR(ROUND(C5/B5*100,1),0)',
      ),
  },
  {
    id: 'notice',
    title: '名单批量通知',
    kind: 'sheet',
    hint: '逐行生成个性化通知',
    create: () => {
      const book = workbookFromText(
        '姓名\t组别\t时间\t地点\n同学甲\t第一组\t周一 09:00\t研讨室 A\n同学乙\t第二组\t周二 14:00\t研讨室 B',
      )
      book.sheets[0].message =
        '{{姓名}}，你好！\n{{组别}}的汇报将于{{时间}}在{{地点}}举行。请提前 10 分钟到场。'
      return book
    },
  },
  {
    id: 'defense',
    title: '论文答辩',
    kind: 'slides',
    hint: '研究动机、方法和贡献',
    create: () =>
      deckFromText(`# 论文题目
学位论文答辩
答辩人 · 指导教师

## 研究问题
研究背景
已有工作的局限
本文希望回答的问题
> 讲稿：用一个具体场景说明研究动机。

## 研究方法
数据来源与样本
变量与分析方法
可重复性与伦理说明

## 核心结果
列出最重要的发现
加入对应数据或图表
说明不确定性

## 贡献与展望
研究贡献
适用边界
后续工作

## 感谢聆听
敬请批评指正`),
  },
  {
    id: 'review',
    title: '文献综述矩阵',
    kind: 'research',
    hint: '检索、筛选、精读与比较',
    create: () => ({ kind: 'research', sources: [], style: 'gb' }),
  },
  {
    id: 'unit-monthly',
    title: '单位月报',
    kind: 'sheet',
    hint: '多指标交叉汇总，可刷新',
    create: monthlyReport,
  },
]
