import type { BoardData, BoardTemplate, DiagramEdge, DiagramNode } from './contracts'
import { arrange } from './layout'
import { blank, edge, node } from './model'

type Named = Exclude<BoardTemplate, 'blank'>
interface Sample {
  id: Named
  title: string
  caption: string
  create: () => BoardData
}

function box(
  id: string,
  label: string,
  x: number,
  y: number,
  tone: number,
  extra: Partial<DiagramNode> = {},
) {
  return node(label, { id, x, y, tone, ...extra })
}
function link(from: string, to: string, label = '', extra: Partial<DiagramEdge> = {}) {
  return edge(from, to, { label, ...extra })
}

function research(): BoardData {
  return {
    ...blank('教学支持与课程达成度 · 研究假设'),
    nodes: [
      box('resource', '学习资源质量', 0, 0, 1, {
        detail: '材料可达性与适切性',
        width: 192,
        group: 'input',
      }),
      box('feedback', '反馈质量', 0, 126, 1, { detail: '教师反馈的可操作性', width: 192, group: 'input' }),
      box('engagement', '学习投入', 322, 63, 0, {
        detail: '中介变量 · 行为与情感',
        fill: 'solid',
        width: 218,
      }),
      box('outcome', '课程达成度', 670, 63, 2, { detail: '结果变量 · 课程测评', width: 208 }),
      box('regulate', '自我调节能力', 322, -87, 3, {
        detail: '调节变量 · 学习策略',
        shape: 'pill',
        width: 218,
      }),
      box('prior', '先验知识', 322, 216, 5, { detail: '控制变量 · 入课前测', fill: 'paper', width: 218 }),
    ],
    groups: [{ id: 'input', label: '自变量 · 教学支持', tone: 1 }],
    edges: [
      link('resource', 'engagement', 'H1'),
      link('feedback', 'engagement', 'H2'),
      link('engagement', 'outcome', 'H3'),
      link('regulate', 'engagement', 'H4 · 调节', { dashed: true }),
      link('prior', 'outcome', '控制', { dashed: true, routing: 'elbow' }),
    ],
  }
}

function mind(): BoardData {
  const start = node('信息素养课程', { id: 'course', shape: 'pill', width: 170, fill: 'solid' })
  const data = blank('信息素养 · 课程思维导图')
  data.theme = 'ocean'
  data.nodes.push(start)
  const units = [
    ['检索方法', '拆解问题', '检索式与数据库'],
    ['审辨能力', '作者与证据', '偏差和适用范围'],
    ['写作规范', '引用与转述', '版本管理'],
    ['协作与反馈', '同伴互评', '学习反思'],
  ]
  units.forEach(([topic, ...leaves], i) => {
    const tone = i + 1
    const branch = node(topic, { tone, width: 144, fill: 'soft' })
    data.nodes.push(branch)
    data.edges.push(link(start.id, branch.id, '', { arrow: 'none' }))
    leaves.forEach((title) => {
      const leaf = node(title, { tone, width: 156, fill: 'paper' })
      data.nodes.push(leaf)
      data.edges.push(link(branch.id, leaf.id, '', { arrow: 'none' }))
    })
  })
  return arrange(data, 'mind')
}

function process(): BoardData {
  return {
    ...blank('需求评审与交付验收'),
    theme: 'forest',
    nodes: [
      box('start', '提交需求', 0, 0, 0, { shape: 'pill', fill: 'solid', width: 134 }),
      box('review', '确认范围', 205, 0, 2, { width: 148 }),
      box('demo', '交付试用', 424, 0, 2, { width: 148 }),
      box('decision', '验收通过？', 641, -17, 3, { shape: 'diamond', width: 190 }),
      box('release', '正式发布', 920, 0, 0, { shape: 'pill', fill: 'solid', width: 134 }),
      box('backlog', '登记改进项', 649, 154, 4, { width: 174 }),
      box('fix', '修复与回归', 424, 154, 4, { width: 148 }),
    ],
    edges: [
      link('start', 'review'),
      link('review', 'demo'),
      link('demo', 'decision'),
      link('decision', 'release', '是'),
      link('decision', 'backlog', '否'),
      link('backlog', 'fix'),
      link('fix', 'demo', '复验', { dashed: true }),
    ],
  }
}

function architecture(): BoardData {
  return {
    ...blank('共享空间预约 · 服务架构'),
    theme: 'midnight',
    groups: [
      { id: 'access', label: '接入层', tone: 1 },
      { id: 'services', label: '领域服务', tone: 0 },
      { id: 'storage', label: '数据与消息', tone: 2 },
    ],
    nodes: [
      box('student', '学生端', 0, 48, 1, { width: 148, group: 'access' }),
      box('campus', '管理端', 0, 194, 1, { width: 148, group: 'access' }),
      box('gateway', 'API 网关', 258, 109, 0, { width: 178, fill: 'solid', detail: '身份与访问策略' }),
      box('catalog', '空间目录', 557, 0, 0, { group: 'services' }),
      box('booking', '预约服务', 557, 120, 0, { group: 'services' }),
      box('events', '消息订阅', 557, 240, 0, { group: 'services' }),
      box('cache', '可用时段缓存', 862, -8, 2, { shape: 'database', group: 'storage' }),
      box('db', '预约数据库', 862, 112, 2, { shape: 'database', group: 'storage' }),
      box('stream', '事件队列', 862, 240, 3, { group: 'storage' }),
    ],
    edges: [
      link('student', 'gateway'),
      link('campus', 'gateway'),
      link('gateway', 'catalog'),
      link('gateway', 'booking'),
      link('gateway', 'events'),
      link('catalog', 'cache'),
      link('booking', 'db', '事务'),
      link('booking', 'stream', '发布', { dashed: true }),
      link('stream', 'events', '订阅', { dashed: true }),
    ],
  }
}

function gantt(): BoardData {
  const tasks: [string, number, number, number, number][] = [
    ['界定问题与目标', 1, 2, 100, 0],
    ['资料检索与筛选', 1, 3, 86, 1],
    ['访谈提纲与试访', 3, 2, 55, 2],
    ['汇总与主题编码', 4, 3, 20, 3],
    ['初稿与同伴评阅', 6, 2, 0, 4],
    ['修订与成果汇报', 7, 2, 0, 0],
  ]
  const data = blank('课程调研项目 · 八周计划')
  data.nodes = tasks.map(([label, start, duration, progress, tone]) =>
    node(label, { tone, span: { start, duration, progress } }),
  )
  return arrange(data, 'gantt')
}

function timeline(): BoardData {
  const stages = [
    ['问题定义', '第 1 周 · 目标与边界'],
    ['用户访谈', '第 2 周 · 需求摘要'],
    ['原型走查', '第 3 周 · 操作路径'],
    ['小范围试点', '第 4 周 · 反馈清单'],
    ['发布评审', '第 5 周 · 验收记录'],
    ['项目复盘', '第 6 周 · 改进计划'],
  ]
  const data = blank('服务改进 · 里程碑计划')
  data.theme = 'copper'
  data.nodes = stages.map(([label, detail], i) =>
    node(label, { detail, tone: i, width: 192, fill: i % 2 ? 'soft' : 'solid' }),
  )
  return arrange(data, 'timeline')
}

export const templates: Sample[] = [
  { id: 'research', title: '论文研究框架', caption: '变量、假设与控制关系', create: research },
  { id: 'mind', title: '课程思维导图', caption: '概念分支与学习要点', create: mind },
  { id: 'process', title: '业务流程', caption: '判断、验收与回退路径', create: process },
  { id: 'architecture', title: '软件架构', caption: '接入、领域服务与存储', create: architecture },
  { id: 'gantt', title: '项目甘特图', caption: '工期、并行任务与进度', create: gantt },
  { id: 'timeline', title: '里程碑时间线', caption: '阶段目标与关键交付', create: timeline },
]
export const template = (id: BoardTemplate): BoardData =>
  templates.find((t) => t.id === id)?.create() || blank()
