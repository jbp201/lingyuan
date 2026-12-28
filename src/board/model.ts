import type {
  BoardData,
  DiagramEdge,
  DiagramNode,
  Fill,
  Layout,
  Routing,
  Shape,
  Theme,
  Unit,
} from './contracts'

export const maxNodes = 320
export const maxEdges = 700
export const maxGroups = 70
export const textLimit = 1_500_000
export const nodeWidth = 176
export const layouts: Record<Layout, string> = {
  free: '自由画布',
  mind: '思维导图',
  horizontal: '从左到右',
  vertical: '从上到下',
  grid: '卡片网格',
  timeline: '时间线',
  gantt: '甘特图',
}
export const shapes: Record<Shape, string> = {
  card: '圆角矩形',
  pill: '胶囊',
  diamond: '判断框',
  ellipse: '椭圆',
  note: '便笺',
  database: '数据库',
  text: '文字',
}
export const fills: Record<Fill, string> = { solid: '实色', soft: '柔和', paper: '描边' }
export const routes: Record<Routing, string> = { curve: '曲线', elbow: '折线', line: '直线' }
export const units: Record<Unit, string> = { day: '天', week: '周', month: '月' }
export const themeLabels: Record<Theme, string> = {
  iris: '紫藤',
  ocean: '海岸',
  forest: '松林',
  copper: '陶土',
  mono: '黑白',
  midnight: '夜航',
}
export const uid = (): string => crypto.randomUUID()
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export const rounded = (v: number) => Math.round(v * 10) / 10
export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请重试。'
export function today() {
  const date = new Date()
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export function blank(title = '未命名白板'): BoardData {
  return {
    format: 'lingyuan.board',
    version: 1,
    title,
    layout: 'free',
    theme: 'iris',
    nodes: [],
    edges: [],
    groups: [],
    calendar: { origin: today(), unit: 'week' },
  }
}
export function node(label: string, extra: Partial<DiagramNode> = {}): DiagramNode {
  return {
    id: uid(),
    label,
    detail: '',
    shape: 'card',
    fill: 'soft',
    tone: 0,
    x: 0,
    y: 0,
    width: nodeWidth,
    ...extra,
  }
}
export function edge(from: string, to: string, extra: Partial<DiagramEdge> = {}): DiagramEdge {
  return { id: uid(), from, to, label: '', routing: 'curve', arrow: 'end', dashed: false, ...extra }
}

export function verifySize(data: BoardData) {
  if (data.nodes.length > maxNodes) throw new Error('单张白板最多 ' + maxNodes + ' 个节点，请按主题拆分。')
  if (data.edges.length > maxEdges) throw new Error('单张白板最多 ' + maxEdges + ' 条连线。')
  if (data.groups.length > maxGroups) throw new Error('单张白板最多 ' + maxGroups + ' 个分组。')
}
