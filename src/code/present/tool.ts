import type { Tool, ToolContext } from '../../engine'
import type { CodeWorkspace } from '../workspace'
import { projectDocument } from '../project-documents'
import { identity, maxBatch, outputItems, presentName, type ListedFile } from './records'

export const presentationSchema: Omit<Tool, 'execute'> = {
  name: presentName,
  risk: 'read',
  description:
    '把当前项目中已有的最终文件列到回复里供用户查看、另存或打包。路径须确切，优先选 1、2 个最相关的成品。可列普通源码、文本、DOCX、XLSX、PPTX 和 PDF。只校验版本，不创建或上传，不能代替 edit_files。仅修改源码时不必重复列出。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['files'],
    properties: {
      files: {
        type: 'array',
        minItems: 1,
        maxItems: maxBatch,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['path'],
          properties: {
            path: { type: 'string', minLength: 1, maxLength: 420 },
            note: { type: 'string', maxLength: 80 },
          },
        },
      },
    },
  },
}

export function presentTool(
  workspace: CodeWorkspace,
  lease: string,
  active: () => boolean,
  request: string,
): Tool {
  const current = (ctx: ToolContext) => {
    ctx.signal.throwIfAborted()
    const state = workspace.getState()
    if (ctx.mode !== 'execute' || !active() || state.opening || state.writing)
      throw Error('对话或项目已变化，请重新检查。')
    return workspace.assertCurrent(lease)
  }
  return {
    ...presentationSchema,
    async prepare(args, ctx) {
      const project = current(ctx)
      const files = outputItems(args)
      const names = files.filter((row) => projectDocument(row.path))
      if (names.length && project.kind !== 'desktop') throw Error('内置项目仅支持列出文本文件。')
      const explicit = request.replaceAll('\\', '/')
      const confirmRead = names.some(({ path }) => {
        // A name contained in a longer path is not an explicit request for it.
        let at = explicit.indexOf(path)
        while (at !== -1) {
          const before = explicit.slice(0, at)
          const after = explicit.slice(at + path.length)
          if (!/[\p{L}\p{N}_.\/-]$/u.test(before) && !/^[\p{L}\p{N}_.\/-]/u.test(after)) return false
          at = explicit.indexOf(path, at + path.length)
        }
        return true
      })
      return {
        summary: '列出项目成果 · ' + files.length + ' 个文件',
        confirmRead,
        detail: confirmRead
          ? '仅向当前模型确认所列文件的相对路径、大小和是否存在，不发送文件内容。\n\n' +
            files.map((item) => item.path).join('\n')
          : undefined,
      }
    },
    async execute(args, ctx) {
      const folder = current(ctx)
      const requested = outputItems(args)
      await workspace.refresh()
      const files: ListedFile[] = []
      for (const item of requested) {
        current(ctx)
        const stamp = await workspace.projectResult(item.path, lease)
        if (!stamp.size) throw Error(item.path + ' 当前为空。请核对生成结果再交付。')
        files.push({ ...item, bytes: stamp.size, version: stamp.version })
      }
      current(ctx)
      const result = JSON.stringify({
        files: files.map(({ path, bytes }) => ({ path, bytes })),
        message: '已核对保存版并列在本机回复中。没有运行或复制文件。',
      })
      return {
        reference: identity(folder.id, files),
        text:
          result.length <= (ctx.outputChars ?? 3600)
            ? result
            : '已核对并列出 ' + files.length + ' 个项目文件。',
      }
    },
  }
}
