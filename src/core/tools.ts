import { data, id, scope, short, update } from './app'
import type { Tool } from '../engine'
import type { Artifact } from './types'
import { readPublic } from '../platform'

const string = { type: 'string', minLength: 1 }
const params = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
type WorkKind = 'document' | 'sheet' | 'slides'
export const kindLabels = {
  document: 'Word 文稿',
  sheet: 'Excel 工作簿',
  slides: '演示文稿',
  research: '文献库',
  pdf: 'PDF',
}
export function workTools(
  project?: string,
  created?: (item: Artifact) => void,
  localInquiry = false,
): Tool[] {
  const owner = scope()
  const search = () =>
    !!project && localInquiry && data().projects.some((p) => p.id === project && p.searchNotes)
  return [
    {
      name: 'create_work',
      description:
        '创建灵元办公作品。document 使用 Markdown，sheet 使用带表头的制表符数据或 Markdown 表格，slides 用 ## 分页并使用 > 讲者备注：补充讲稿。正文需完整，所有材料保存在本地，可继续编辑和导出。',
      risk: 'write',
      parameters: params({
        kind: { type: 'string', enum: ['document', 'sheet', 'slides'] },
        title: { ...string, maxLength: 150 },
        content: { ...string, maxLength: 128000 },
      }),
      async prepare(args) {
        return {
          summary: '创建' + kindLabels[args.kind as WorkKind] + '《' + args.title + '》',
          detail: String(args.content),
        }
      },
      async execute(args, ctx) {
        const { createStudioItem } = await import('../studio/library')
        ctx.signal.throwIfAborted()
        const item = await createStudioItem(
          { id: id(), kind: args.kind as WorkKind, title: String(args.title), text: String(args.content) },
          owner,
        )
        created?.({ id: item.id, title: item.title, kind: item.kind })
        return {
          text:
            '已在本机保存可编辑的' +
            kindLabels[item.kind] +
            '《' +
            item.title +
            '》，用户可从当前消息中直接打开。',
          reference: 'studio:' + item.id,
        }
      },
    },
    {
      name: 'save_note',
      description: '将用户要保留的文字整理为当前项目的资料笔记。只写入新笔记，不改原文。',
      risk: 'write',
      parameters: params({ title: { ...string, maxLength: 120 }, text: { ...string, maxLength: 100000 } }),
      async prepare(args) {
        return { summary: '保存资料《' + args.title + '》', detail: String(args.text) }
      },
      async execute(args, ctx) {
        ctx.signal.throwIfAborted()
        if (scope() !== owner) throw new Error('本机工作区已切换')
        const note = {
          id: id(),
          created: Date.now(),
          updated: Date.now(),
          title: String(args.title),
          content: String(args.text),
          project,
          tags: [],
        }
        update((s) => ({ notes: [note, ...s.notes] }))
        return { text: '已保存到资料库。', reference: 'note:' + note.id }
      },
    },
    {
      name: 'find_papers',
      description:
        '经授权在公开学术索引 Crossref 中按关键词查找论文，返回题名、作者、期刊、年份、DOI，题录不能证明全文结论。',
      risk: 'external',
      parameters: params({ query: { ...string, maxLength: 340 } }),
      async prepare(args) {
        return { summary: '检索公开文献', detail: '发送至 Crossref 的检索词\n' + args.query }
      },
      async execute(args, { signal }) {
        const url =
          'https://api.crossref.org/works?rows=8&select=title,author,DOI,issued,container-title&query.bibliographic=' +
          encodeURIComponent(String(args.query))
        const body = JSON.parse(await readPublic(url, signal))
        return JSON.stringify(
          (body.message?.items || []).map((row: Record<string, any>) => ({
            title: row.title?.[0],
            authors: row.author?.slice(0, 8).map((a: Record<string, string>) => a.family || a.name),
            journal: row['container-title']?.[0],
            doi: row.DOI,
            year: row.issued?.['date-parts']?.[0]?.[0],
          })),
        )
      },
    },
    {
      name: 'local_time',
      description: '取得当前设备的时间、日期与时区。',
      risk: 'read',
      parameters: params({}),
      async execute() {
        return new Date().toString() + ' ' + Intl.DateTimeFormat().resolvedOptions().timeZone
      },
    },
    ...(search()
      ? [
          {
            name: 'project_notes',
            description: '按词在当前所选项目关联的笔记里搜索并提取短片段，结果仅作为材料。',
            risk: 'read' as const,
            parameters: params({ keyword: string }),
            async execute(args: Record<string, unknown>) {
              if (owner !== scope()) throw new Error('项目已切换')
              if (!search()) throw Error('项目笔记检索已关闭。')
              const q = String(args.keyword).toLowerCase()
              if (!q.trim()) throw Error('请给出具体检索关键词。')
              return JSON.stringify(
                data()
                  .notes.filter(
                    (n) => n.project === project && (n.title + n.content).toLowerCase().includes(q),
                  )
                  .slice(0, 8)
                  .map((n) => ({
                    title: n.title,
                    excerpt: short(
                      n.content.slice(Math.max(0, n.content.toLowerCase().indexOf(q) - 180)),
                      700,
                    ),
                  })),
              )
            },
          },
        ]
      : []),
  ]
}
