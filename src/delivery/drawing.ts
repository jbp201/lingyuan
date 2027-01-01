import type { Tool } from '../engine'
import type { FileSet } from './files'
import { checkedFiles } from './files'
import { verifyDrawing, vectorAdvice } from './vector-check'

export const drawingName = 'compose_svg'
export type DrawingDraft = { set: FileSet; layers: string[]; width: number; height: number }
type Layout = { width: number; height: number; title: string; path: string }
type Proposal = {
  layout: Layout
  layers: Map<string, string>
  bundle: FileSet
  name: string
  finish: boolean
}

const xml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** A new, per-turn canvas. Only completed, decoded calls reach the draft.
 * No streaming fragment, unapproved call or partially parsed XML is applied. */
export function drawingTool(
  record: (draft: DrawingDraft | undefined, result?: FileSet) => void,
  previous?: DrawingDraft,
  targetName?: string,
): Tool {
  let layout: Layout | undefined
  let layers = new Map<string, string>()
  let delivered = false
  if (previous) {
    const { title, files } = previous.set
    const { width, height } = previous
    const [base] = checkedFiles(files)
    if (
      !base ||
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 32 ||
      height < 32 ||
      width > 8192 ||
      height > 8192 ||
      !/\.svg$/iu.test(base.path)
    )
      throw Error('草图尺寸或文件名有变化。')
    layout = { width, height, title, path: targetName || base.path }
    const body = base.text.match(/^<svg\b[^>]*>\n<title>[\s\S]*?<\/title>\n([\s\S]+)\n<\/svg>$/u)?.[1]
    if (!body) throw Error('草图原文有变化，请重新选择。')
    layers.set('已有画面', body)
  }
  const side = { type: 'integer', minimum: 32, maximum: 8192 }
  return {
    name: drawingName,
    risk: 'write',
    description:
      '在当前对话中分层生成一份 SVG 动画。每次提交一个完整图层。相同名称会在原位置替换。首次默认 960×640。可使用原生 SVG 和 CSS，无脚本、外链或项目写入。最后一层 finish=true。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['layer', 'markup', 'finish'],
      properties: {
        title: { type: 'string', maxLength: 80, description: '首层指定画名' },
        path: {
          type: 'string',
          maxLength: 120,
          description: '首层可选文件名，后缀 .svg。优先使用用户在目标中指定的名称。',
        },
        width: side,
        height: side,
        layer: { type: 'string', minLength: 1, maxLength: 48, description: '简短图层名' },
        markup: {
          type: 'string',
          minLength: 1,
          maxLength: 16_000,
          description: '只写本层闭合的 XML 片段，可以有多个同级图形和 defs，不加外层 svg 或代码围栏',
        },
        finish: { type: 'boolean', description: '全部完成且已有动画时为 true。成功后直接交付' },
      },
    },
    async prepare(args, context) {
      if (delivered) throw Error('本次动画已交付，不再重复绘制。')
      const name = String(args.layer).trim()
      const markup = String(args.markup).trim()
      if (!markup || !name || /[\p{Cc}]/u.test(name)) throw Error('请给本层取一个简短名字并提供图形。')
      const initial = layout ?? {
        width: Number(args.width ?? 960),
        height: Number(args.height ?? 640),
        title: String(args.title || '动画').trim() || '动画',
        path: targetName || String(args.path || '动画.svg').trim(),
      }
      if (!/^[^/\\]+\.svg$/iu.test(initial.path)) throw Error('请使用单独的 .svg 文件名。')
      if (
        (args.width != null && Number(args.width) !== initial.width) ||
        (args.height != null && Number(args.height) !== initial.height)
      )
        throw Error('画布已经固定为 ' + initial.width + ' × ' + initial.height + '，请沿用此尺寸。')
      const next = new Map(layers)
      next.set(name, markup)
      const { width, height, title, path } = initial
      const source = [
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
          width +
          '" height="' +
          height +
          '" viewBox="0 0 ' +
          width +
          ' ' +
          height +
          '">',
        '<title>' + xml(title) + '</title>',
        ...next.values(),
        '</svg>',
      ].join('\n')
      if (source.length > 90_000) throw Error('画面过于复杂。请合并图层或复用图形。')
      if (
        /<(?:script|foreignObject|iframe|image|audio|video|object)\b|<\?|<!DOCTYPE|\bon[a-z]+\s*=|\bhref\s*=\s*["'](?!#)|@import\b/iu.test(
          source,
        )
      )
        throw Error('图层请只用自包含的 SVG 元素和动画，不加入脚本、外部链接或嵌入页面。')
      const finish = args.finish === true
      let checked
      try {
        checked = await verifyDrawing(source, finish ? 'animation' : 'image', context.signal)
      } catch (e) {
        context.signal.throwIfAborted()
        const message = e instanceof Error ? e.message.split('。')[0] : 'XML 无法显示'
        throw Error(message + '。上一版未变，请只修正本次图层并用 compose_svg 重交。')
      }
      const bundle = {
        id: crypto.randomUUID(),
        title,
        files: checkedFiles([{ path, text: checked.text }]),
      }
      return {
        summary: '绘制「' + name + '」 · ' + (finish ? '完成动画' : next.size + ' 层草稿'),
        detail: '仅在本次对话内绘制，不改动项目。\n' + markup,
        prepared: { layout: initial, layers: next, bundle, name, finish } satisfies Proposal,
      }
    },
    async execute(_, context) {
      const pending = context.prepared as Proposal
      context.signal.throwIfAborted()
      const names = Array.from(pending.layers.keys())
      if (pending.finish) record(undefined, pending.bundle)
      else
        record({
          set: pending.bundle,
          layers: names,
          width: pending.layout.width,
          height: pending.layout.height,
        })
      layout = pending.layout
      layers = pending.layers
      delivered = pending.finish
      return {
        text: pending.finish
          ? '已交付 ' +
            layout.path +
            '，共 ' +
            layers.size +
            ' 层，SVG 可解码。' +
            vectorAdvice(pending.bundle.files[0]?.text ?? '')
          : '已在本机保留可预览草稿。尺寸 ' +
            layout.width +
            '×' +
            layout.height +
            '。已包含图层 ' +
            JSON.stringify(names) +
            '。继续调用 compose_svg 补充后续图层，完成时 finish=true。',
        reference: (pending.finish ? 'files:' : 'drawing:') + pending.bundle.id,
      }
    },
  }
}
