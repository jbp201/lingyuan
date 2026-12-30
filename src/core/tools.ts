import { data, id, scope, short, update } from './app'
import type { Tool } from '../engine'
import type { Artifact } from './types'
import { readPublic } from '../platform'
import { officeTool } from '../delivery/office'

const string = { type: 'string', minLength: 1 }
const params = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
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
  request = '',
  papers?: (batch: import('../paper-cards/model').PaperBatch) => void,
  register?: import('../office/verification/lane').RegisterWork,
): Tool[] {
  const owner = scope()
  const search = () =>
    !!project && localInquiry && data().projects.some((p) => p.id === project && p.searchNotes)
  return [
    officeTool(owner, request, created, register),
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
        '授权后在公开学术索引 Crossref 中查找论文，返回题名、作者、期刊、年份、DOI。已知 DOI 只填独立编号并选 method=doi，完整题名用 title，主题词用 keywords。题录不能证明全文结论。',
      risk: 'external',
      parameters: {
        type: 'object',
        properties: {
          query: { ...string, maxLength: 340 },
          method: { type: 'string', enum: ['title', 'keywords', 'doi'] },
        },
        additionalProperties: false,
        required: ['query'],
      },
      async prepare(args) {
        const { crossrefQuery } = await import('../paper-cards/query')
        const source = crossrefQuery(String(args.query), args.method, request, !!papers)
        return {
          summary: source.caption,
          detail:
            '发送至 Crossref 的' +
            (source.type === 'doi' ? ' DOI' : source.type === 'title' ? '题名' : '检索词') +
            '\n' +
            source.term,
          prepared: source,
        }
      },
      async execute(args, ctx) {
        const { signal } = ctx
        const { crossrefQuery, crossrefResults, modelRecords } = await import('../paper-cards/query')
        const source = crossrefQuery(String(args.query), args.method, request, !!papers)
        if ((ctx.prepared as typeof source)?.url !== source.url)
          throw Error('检索目标发生变化，请重新确认。')
        signal.throwIfAborted()
        const resultRows = crossrefResults(source, JSON.parse(await readPublic(source.url, signal)))
        const result = JSON.stringify(modelRecords(resultRows))
        if (papers && owner === scope() && !signal.aborted) {
          try {
            const { captureSearch } = await import('../paper-cards/capture')
            const batch = captureSearch(resultRows, ctx)
            if (batch && owner === scope() && !signal.aborted) papers(batch)
          } catch {
            // A malformed optional record cannot change the original tool response.
            signal.throwIfAborted()
          }
        }
        return result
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
