import type { Tool, ToolContext } from '../../engine/contracts'
import { redact } from '../../engine/common'
import type { ProjectFile, WorkspaceProject } from '../contracts'
import type { CodeWorkspace } from '../workspace'
import { inventory, type Filter } from './inventory'
import { responseBudget, completeJSON } from './pages'
import { searchReference } from '../read-records/reference'

const word = { type: 'string', minLength: 1 }
const include = { type: 'string', maxLength: 1024 }
export function listPage(
  raw: ProjectFile[],
  project: string,
  scope: Filter,
  offset: number,
  treeTruncated: boolean,
  budget: number,
) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw Error('请用上页 next 作为 offset。')
  const { list, oversized } = inventory(raw, scope)
  const files: string[] = []
  const total = list.length
  const page = {
    project: redact(project)
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .slice(0, 120)
      .replace(/[\uD800-\uDBFF]$/, ''),
    total,
    truncated: treeTruncated || !!oversized,
    treeTruncated: treeTruncated || undefined,
    oversized: oversized || undefined,
    files,
  }
  function pageValue() {
    const next = offset + files.length
    return { ...page, next: next < total ? next : undefined }
  }
  for (const file of list.slice(offset, offset + 160)) {
    files.push(file.path)
    if (JSON.stringify(pageValue()).length > budget) {
      files.pop()
      break
    }
  }
  if (!files.length && offset < total)
    return completeJSON(
      {
        total,
        files: [],
        truncated: true,
        notice: '路径超过本次预算，请单独调用或缩小范围。',
      },
      budget,
    )
  return completeJSON(pageValue(), budget)
}

export function projectSearchTools(
  workspace: CodeWorkspace,
  project: WorkspaceProject,
  current: (ctx: ToolContext) => void,
): Tool[] {
  return [
    {
      name: 'list_files',
      risk: 'read',
      description:
        '列当前项目可用的文本文件路径（单文件限 2 MiB）。prefix 为前缀，path 为目录或文件。include 支持 *、?、**、{ts,tsx}，逗号分隔，! 排除。纯文件名跨目录。续页用 offset=next。',
      parameters: {
        type: 'object',
        properties: {
          prefix: { type: 'string' },
          path: word,
          include,
          offset: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
      async execute(args, ctx) {
        current(ctx)
        await workspace.refresh()
        current(ctx)
        const { files, truncated } = workspace.getState()
        return listPage(
          files,
          project.name,
          {
            path: args.path as string | undefined,
            prefix: args.prefix as string | undefined,
            include: args.include as string | undefined,
          },
          Number(args.offset ?? 0),
          truncated,
          responseBudget(ctx.outputChars),
        )
      },
    },
    {
      name: 'search_files',
      risk: 'read',
      description:
        '在保存版文本中按字面量查找，返回相对路径、行列及片段。path、include 同 list_files，matchCase 区分大小写，whole 全词。有 next 时保持原条件用 cursor=next 续查。截断不表示查全。',
      parameters: {
        type: 'object',
        properties: {
          query: word,
          path: word,
          include,
          matchCase: { type: 'boolean' },
          whole: { type: 'boolean' },
          cursor: word,
        },
        required: ['query'],
        additionalProperties: false,
      },
      async execute(args, ctx) {
        current(ctx)
        const budget = responseBudget(ctx.outputChars)
        const { localVersions, ...result } = await workspace.find(
          {
            query: String(args.query),
            path: args.path as string | undefined,
            include: args.include as string | undefined,
            matchCase: args.matchCase === true,
            whole: args.whole === true,
            cursor: args.cursor as string | undefined,
            limit: 35,
            outputChars: budget,
            captureVersions: true,
          },
          project.lease,
        )
        current(ctx)
        return { text: completeJSON(result, budget), reference: searchReference(project.id, localVersions) }
      },
    },
  ]
}
