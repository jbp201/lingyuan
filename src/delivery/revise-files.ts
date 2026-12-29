import { createTwoFilesPatch } from 'diff'
import { relativeName, normalized } from '../code/files'
import type { Attachment, Thread } from '../core/types'
import type { Tool, ToolArgs } from '../engine'
import { checkedFiles, type FileSet } from './files'
import { originalFiles } from './source-review'

type Edit = { before: string; after: string }
type Change = {
  path: string
  action: 'replace' | 'write' | 'add' | 'remove'
  edits?: Edit[]
  text?: string
}
type Prepared = { set: FileSet; detail: string; changed: string[] }
const phrase = (maxLength: number, minLength = 0) => ({ type: 'string', maxLength, minLength })
const object = (properties: ToolArgs, required: string[]) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
})

function updateText(previous: string, edits?: Edit[]) {
  if (!edits?.length) throw Error('请提供之前文本与替换内容。')
  const eol = previous.includes('\r\n') ? '\r\n' : '\n'
  const input = normalized(previous)
  const positions = edits
    .map((edit) => {
      const before = normalized(edit.before),
        after = normalized(edit.after)
      const start = input.indexOf(before)
      if (!before || start < 0 || start !== input.lastIndexOf(before))
        throw Error('before 必须是原文件里仅出现一次的确切片段。请包含附近几行，再提交同一个文件的修改。')
      return { start, end: start + before.length, after }
    })
    .sort((a, b) => b.start - a.start)
  let result = input,
    limit = input.length
  for (const part of positions) {
    if (part.end > limit) throw Error('同一文件有重叠的替换位置，请合并这几处修改。')
    result = result.slice(0, part.start) + part.after + result.slice(part.end)
    limit = part.start
  }
  return eol === '\n' ? result : result.replaceAll('\n', eol)
}

export function revisedSources(base: FileSet, scope: string[], changes: Change[], title: string): Prepared {
  const files = new Map(checkedFiles(base.files).map((f) => [f.path, f.text]))
  const allowed = new Set(scope)
  const seen = new Set<string>(),
    patches: string[] = []
  let length = 0
  for (const op of changes) {
    const path = relativeName(op.path)
    const match = path.normalize('NFC').toLowerCase()
    if (seen.has(match)) throw Error('请把同一个路径的多处改动合并到一项中。')
    seen.add(match)
    const prior = files.get(path)
    if (op.action === 'add') {
      if ([...files.keys()].some((n) => n.normalize('NFC').toLowerCase() === match))
        throw Error('新增路径已被占用，请换名或选择它进行修改。')
    } else if (prior === undefined || !allowed.has(path)) {
      throw Error('只能修改本轮已勾选的原始文件。其他原始文件将随副本原样保留。')
    }
    const replacing = op.action === 'replace',
      deleting = op.action === 'remove'
    if ((!replacing && op.edits?.length) || ((replacing || deleting) && op.text !== undefined))
      throw Error('replace 只传 edits，remove 不传正文，其他操作只传 text。')
    if (!deleting && !replacing && typeof op.text !== 'string') throw Error('请提供完整文件正文。')
    const value = deleting ? undefined : replacing ? updateText(prior!, op.edits) : op.text!
    if (value === prior) throw Error(path + ' 没有变化，请只提交需要修改的文件。')
    if (value === undefined) files.delete(path)
    else files.set(path, value)
    const patch = createTwoFilesPatch(
      prior === undefined ? '/dev/null' : 'a/' + path,
      value === undefined ? '/dev/null' : 'b/' + path,
      prior ?? '',
      value ?? '',
      '',
      '',
      { context: 3, timeout: 170, maxEditLength: 5000 },
    )
    if (!patch || (length += patch.length) > 120000) throw Error('本次差异过长，请缩小修改范围后重新提出。')
    patches.push(patch)
  }
  if (!seen.size) throw Error('请选择至少一个文件。')
  const contents = checkedFiles([...files].map(([path, text]) => ({ path, text })))
  return {
    set: { id: crypto.randomUUID(), title: title.trim() || base.title + ' · 修订版', files: contents },
    detail: patches.join('\n'),
    changed: changes.map((x) => x.path),
  }
}

export function reviseFilesTool(
  owner: string,
  thread: () => Thread | undefined,
  file: Attachment,
  receive: (set: FileSet) => void,
): Tool {
  const ref = file.sourceVersion!
  let committed = false
  return {
    name: 'revise_files',
    risk: 'write',
    description:
      '修改本轮明确选择的对话文件并交付一套新的完整副本。只提交有变化的文件，未选和未改的其他文件在本机原样保留。每个路径写一次。局部修改用 replace 和 edits 数组，before 对应修改前唯一片段，after 为新内容。完整改写用 write 加 text。新增用 add 加 text，移除用 remove。不能写入磁盘或执行程序。',
    parameters: object(
      {
        title: phrase(100, 1),
        files: {
          type: 'array',
          maxItems: 30,
          minItems: 1,
          items: object(
            {
              path: phrase(512, 1),
              action: { type: 'string', enum: ['replace', 'write', 'add', 'remove'] },
              text: phrase(128000),
              edits: {
                type: 'array',
                minItems: 1,
                maxItems: 50,
                items: object({ before: phrase(36000, 1), after: phrase(48000) }, ['before', 'after']),
              },
            },
            ['path', 'action'],
          ),
        },
      },
      ['files'],
    ),
    async prepare(args, ctx) {
      ctx.signal.throwIfAborted()
      if (committed) throw Error('本轮已经交付修订副本，不要重复创建。')
      const base = originalFiles(owner, thread(), file)
      const plan = revisedSources(base, ref.paths, args.files as Change[], String(args.title || ''))
      return {
        summary:
          '生成一份文件副本 · 变更 ' +
          plan.changed.length +
          ' 项 · 共 ' +
          plan.set.files.length +
          ' 个文件 · 不覆盖原件',
        detail: plan.detail,
        prepared: plan,
      }
    },
    async execute(_args, ctx) {
      ctx.signal.throwIfAborted()
      originalFiles(owner, thread(), file)
      const plan = ctx.prepared as Prepared
      if (committed) throw Error('本次修订已经交付。')
      receive(plan.set)
      committed = true
      return {
        text:
          '已生成包含 ' +
          plan.set.files.length +
          ' 个文件的完整副本，改动涉及 ' +
          plan.changed.join('、') +
          '。原件保留，可单独预览和保存。本轮没有运行程序或修改本机项目。',
        reference: 'files:' + plan.set.id,
      }
    },
  }
}
