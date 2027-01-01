import type { VectorRequest } from './file-intent'
import { advice, inspect } from './vector/audit'

export const svgNamespace = 'http://www.w3.org/2000/svg'

/** Optional local guidance only. No element insertion, network, file
 * changes or new delivery condition, even for partial legacy sources. */
export function vectorAdvice(text: string): string {
  try {
    const parsed = checkVector(text)
    return parsed.root ? advice(inspect(parsed.root, text)) : ''
  } catch {
    return ''
  }
}

type Fix = '移除代码围栏' | '补齐命名空间' | '修复文本转义'
export type VectorCheck = {
  text: string
  fixes: Fix[]
  error?: string
  animated: boolean
  /** An XML document is never inserted into the application document. */
  root?: SVGSVGElement
}

function readXml(text: string) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  const failure = doc.querySelector('parsererror')
  if (failure) {
    const loc = failure.textContent?.match(/\bline\s+(\d+)(?:\s+at\s+column\s+(\d+))?/iu)
    return {
      error:
        'SVG 结构有误' +
        (loc ? '，请检查第 ' + loc[1] + ' 行' + (loc[2] ? '第 ' + loc[2] + ' 列' : '') : '') +
        '。',
    }
  }
  if (root.localName !== 'svg') return { error: '需要完整的 SVG 根元素。' }
  if (root.namespaceURI !== svgNamespace) return { error: '请检查 SVG 根元素的 xmlns 命名空间。' }
  return { root: root as unknown as SVGSVGElement }
}

/** Small, unambiguous transcription repairs for a new drawing. An existing
 * download always keeps the original bytes. Never invent a closing tag. */
export function checkVector(original: string): VectorCheck {
  const invalid = (error: string): VectorCheck => ({ text: original, error, fixes: [], animated: false })
  if (original.length > 500_000) return invalid('SVG 超过 50 万字符，请精简后重试。')
  if (/<!ENTITY\b/iu.test(original)) return invalid('图片模式不支持自定义 XML 实体。')
  if (typeof DOMParser === 'undefined') return { text: original, fixes: [], animated: false }
  let text = original
  const fixes: Fix[] = []
  const fenced = /^\s*\x60\x60\x60(?:svg|xml)?[ \t]*\r?\n([\s\S]+?)\r?\n\x60\x60\x60\s*$/iu.exec(text)
  if (fenced) {
    text = fenced[1]
    fixes.push('移除代码围栏')
  }
  let parsed = readXml(text)
  if (!parsed.root) {
    // Match only an actual leading root, never SVG-shaped text in a script.
    const head =
      /^(\s*(?:<\?xml\b[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*)<svg(?=[\s/>])((?:[^"'>]|"[^"]*"|'[^']*')*)>/u.exec(
        text,
      )
    if (!head) return invalid(parsed.error)
    let missing = ''
    if (!/\sxmlns\s*=/.test(head[2])) missing += ' xmlns="' + svgNamespace + '"'
    if (/\bxlink:href\s*=/.test(text) && !/\sxmlns:xlink\s*=/.test(head[2]))
      missing += ' xmlns:xlink="http://www.w3.org/1999/xlink"'
    if (missing) {
      const index = head[1].length + 4
      text = text.slice(0, index) + missing + text.slice(index)
      fixes.push('补齐命名空间')
      parsed = readXml(text)
    }
    if (!parsed.root && !/<(?:!|script\b|style\b|\?xml-stylesheet)/iu.test(text)) {
      const escaped = text.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/gu, '&amp;')
      if (escaped !== text) {
        text = escaped
        fixes.push('修复文本转义')
        parsed = readXml(text)
      }
    }
  }
  if (!parsed.root) return invalid(parsed.error)
  const root = parsed.root
  const animated =
    !!root.querySelector('animate, animateTransform, animateMotion, set') ||
    /(?:^|[;"'{\s])(?:-webkit-)?animation(?:-name)?\s*:/iu.test(text)
  return { text, fixes, root, animated }
}

/** Only use the browser image decoder, with the same restrictions as <img>. */
export async function decodeVector(text: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const image = new Image()
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
  const cancel = () => image.removeAttribute('src')
  signal.addEventListener('abort', cancel, { once: true })
  try {
    image.src = url
    await image.decode()
    signal.throwIfAborted()
    if (!image.naturalWidth || !image.naturalHeight) throw Error()
  } catch {
    signal.throwIfAborted()
    throw Error('图片解码失败，请检查 SVG 的尺寸、viewBox、标签和内部引用。')
  } finally {
    signal.removeEventListener('abort', cancel)
    URL.revokeObjectURL(url)
  }
}

export async function verifyDrawing(text: string, kind: VectorRequest, signal: AbortSignal) {
  const check = checkVector(text)
  if (check.error) throw Error(check.error + ' 请用 create_files 重新提交完整的 XML 文件。')
  if (!check.root) return check
  if (kind === 'animation' && !check.animated)
    throw Error('文件中没有原生 SVG 动画或 CSS 动画。请用 SMIL 或 CSS 关键帧让画面动起来，再完整交付。')
  await decodeVector(check.text, signal)
  return check
}
