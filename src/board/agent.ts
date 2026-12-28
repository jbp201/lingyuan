import type { Tool } from '../engine/contracts'
import type { BoardData } from './contracts'
import { fills, layouts, routes, shapes, themeLabels, units } from './model'
import { parseBoard } from './parse'

export type { BoardProps, BoardRequest, BoardData, BoardSummary } from './contracts'
const text = (maxLength: number) => ({ type: 'string', maxLength })
const enumerate = (options: Record<string, string>) => ({ type: 'string', enum: Object.keys(options) })
const integer = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum })
const record = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const identifier = { type: 'string', minLength: 1, maxLength: 80 }
const tone = integer(0, 5)
export const boardGuide = [
  '设计一张可编辑的灵元图解白板，输出 JSON 对象。title 为标题，nodes 是节点数组，edges 是有向连线数组。',
  '节点使用唯一短 id 和 label，可加 detail、shape（card/pill/diamond/ellipse/note/database/text）、tone（0 到 5）、fill（solid/soft/paper）及 group。连线使用 from、to、label，按需加 dashed 或 routing（curve/elbow/line）。groups 中用 id、label、tone 定义已引用的分组。',
  'layout 为 mind 思维图、horizontal 横向流程、vertical 分层图、grid 对照卡片、timeline 时间线或 gantt 甘特图。无须坐标。甘特任务节点加从 1 开始的 start、duration 和 0~100 整数 progress，结束期不超过 104。calendar 可指定 origin（YYYY-MM-DD）与 unit（day/week/month）。',
  '保持标题简短、分支有层次、判断路径有标注。只依据用户提供的材料，未验证的关系请标注为假设。',
].join('\n')

export function createBoardTool(
  scope: string,
  onCreated?: (item: { id: string; title: string }) => void,
): Tool {
  return {
    name: 'create_board',
    risk: 'write',
    description: '在本机新建可编辑的研究框架、思维导图、流程图、架构、时间线或甘特图。' + boardGuide,
    parameters: record(
      {
        title: { ...text(120), minLength: 1 },
        layout: enumerate(layouts),
        theme: enumerate(themeLabels),
        nodes: {
          type: 'array',
          minItems: 1,
          maxItems: 100,
          items: record(
            {
              id: identifier,
              label: { ...text(120), minLength: 1 },
              detail: text(360),
              shape: enumerate(shapes),
              tone,
              fill: enumerate(fills),
              group: identifier,
              start: integer(1, 104),
              duration: integer(1, 104),
              progress: integer(0, 100),
            },
            ['id', 'label'],
          ),
        },
        edges: {
          type: 'array',
          maxItems: 200,
          items: record(
            {
              from: identifier,
              to: identifier,
              label: text(80),
              routing: enumerate(routes),
              dashed: { type: 'boolean' },
              arrow: { type: 'string', enum: ['end', 'both', 'none'] },
            },
            ['from', 'to'],
          ),
        },
        groups: {
          type: 'array',
          maxItems: 30,
          items: record({ id: identifier, label: text(64), tone }, ['id', 'label']),
        },
        calendar: record({ origin: text(10), unit: enumerate(units) }, ['origin', 'unit']),
      },
      ['title', 'layout', 'nodes', 'edges'],
    ),
    async prepare(args, context) {
      context.signal.throwIfAborted()
      const data = parseBoard(args)
      const summary =
        '新建白板《' +
        data.title +
        '》 · ' +
        data.nodes.length +
        ' 个节点，' +
        data.edges.length +
        ' 条连线'
      return { summary, detail: JSON.stringify(args, null, 2), prepared: data }
    },
    async execute(_args, ctx) {
      const approved = ctx.prepared as BoardData | undefined
      if (!approved || approved.format !== 'lingyuan.board') throw new Error('请先确认白板预览。')
      const { createBoard } = await import('./library')
      ctx.signal.throwIfAborted()
      const item = await createBoard(scope, approved)
      onCreated?.({ id: item.id, title: item.data.title })
      return {
        text: '已保存图解白板《' + item.data.title + '》，可编辑节点、导出 SVG 或插入文稿和演示。',
        reference: 'board:' + item.id,
      }
    },
  }
}
