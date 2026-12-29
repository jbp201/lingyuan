/** The opaque frame may report observations. It cannot request files,
 * navigation, an assistant action, storage or any other host capability. */
export const styleKeys = [
  'display',
  'position',
  'width',
  'height',
  'box-sizing',
  'min-width',
  'max-width',
  'margin',
  'padding',
  'border',
  'gap',
  'flex',
  'flex-direction',
  'flex-wrap',
  'align-items',
  'justify-content',
  'grid-template-columns',
  'font-size',
  'font-weight',
  'line-height',
  'text-align',
  'white-space',
  'overflow-wrap',
  'word-break',
  'color',
  'background-color',
  'border-radius',
  'overflow-x',
  'overflow-y',
  'transform',
  'opacity',
  'visibility',
] as const
export type StyleName = (typeof styleKeys)[number]
export type FrameRect = { x: number; y: number; width: number; height: number }
export type Origin = { tag: string; order: number; count: number; id: string; direct: boolean }
export type ElementRef = { tag: string; id: string; classes: string[]; origin?: Origin }
export type RuleRef = {
  selector: string
  owner: number
  owners: number
  order: number
  count: number
  changed: boolean
}
export type Observation = ElementRef & {
  parent: string
  rect: FrameRect
  styles: Partial<Record<StyleName, string>>
  rules: RuleRef[]
  limited: boolean
  inline: 'original' | 'runtime' | 'none'
  issue?: number
}
export const checks = ['overflow', 'alt', 'button', 'field'] as const
export type CheckKind = (typeof checks)[number]
export type PageIssue = ElementRef & { node: number; code: CheckKind; width: number; textOverflow: boolean }
export type Findings = {
  width: number
  height: number
  layout: number
  scrollWidth: number
  visited: number
  total: number
  limited: boolean
  items: PageIssue[]
}
export type RuntimeError = { text: string; script: number; line: number; column: number }
export type ObservationEvent =
  | { kind: 'selection'; selection: Observation; refresh: boolean }
  | { kind: 'outline'; rect: FrameRect | null }
  | { kind: 'findings'; report: Findings }
  | { kind: 'runtime'; error: RuntimeError }
  | { kind: 'removed' | 'cancel' | 'missing' }
export type PreviewControl =
  | { kind: 'pick'; enabled: boolean }
  | { kind: 'scan' | 'clear' | 'refresh' | 'parent' }
  | { kind: 'focus'; id: number }

type Bag = Record<string, unknown>
const bag = (value: unknown): value is Bag => !!value && typeof value === 'object' && !Array.isArray(value)
const integer = (v: unknown, max: number, min = 0): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const text = (v: unknown, max: number) =>
  typeof v === 'string'
    ? v
        .slice(0, max)
        .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
        .trim()
    : ''
const tag = (v: unknown) => {
  const name = text(v, 80)
  return /^[a-z][a-z0-9:-]*$/.test(name) ? name : ''
}
const identifier = (v: unknown) => {
  const name = text(v, 100)
  return /^[\p{L}\p{N}_:+/-]+$/u.test(name) && !name.includes('//') ? name : ''
}
export function logText(v: unknown) {
  return text(v, 1000)
    .replace(/\b(?:blob:|file:|lyapp:|https?:\/\/|data:)[^\s)]+/gi, '[地址]')
    .replace(
      /(\b(?:password|token|authorization|api[_-]?key)\s*[:=]\s*)(?:bearer\s+)?[^\s]+/gi,
      '$1[已隐藏]',
    )
    .slice(0, 640)
}
function rect(v: unknown): FrameRect | null {
  if (!bag(v)) return null
  const { x, y, width, height } = v
  if (
    ![x, y, width, height].every(
      (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 10_000_000,
    )
  )
    return null
  if (Number(width) < 0 || Number(height) < 0) return null
  return { x: Number(x), y: Number(y), width: Number(width), height: Number(height) }
}
function origin(v: unknown): Origin | undefined {
  if (
    !bag(v) ||
    !tag(v.tag) ||
    !integer(v.order, 12000) ||
    !integer(v.count, 12000, 1) ||
    v.order >= v.count
  )
    return
  return {
    tag: tag(v.tag),
    id: identifier(v.id),
    order: v.order,
    count: v.count,
    direct: v.direct === true,
  }
}
function reference(v: Bag): ElementRef | undefined {
  if (!tag(v.tag)) return
  return {
    tag: tag(v.tag),
    id: identifier(v.id),
    classes: Array.isArray(v.classes) ? v.classes.slice(0, 5).map(identifier).filter(Boolean) : [],
    origin: origin(v.origin),
  }
}
function rule(v: unknown): RuleRef[] {
  if (
    !bag(v) ||
    !integer(v.owner, 800, -1) ||
    !integer(v.owners, 800) ||
    !integer(v.order, 12000, -1) ||
    !integer(v.count, 12000)
  )
    return []
  const selector = text(v.selector, 260)
  if (!selector || /\[\s*value\s*[\^$*|~]?=|(?:file|blob|data|lyapp):|https?:\/\/|url\s*\(/i.test(selector))
    return []
  return [
    {
      selector,
      owner: v.owner,
      owners: v.owners,
      order: v.order,
      count: v.count,
      changed: v.changed === true,
    },
  ]
}
function observation(v: unknown): Observation | undefined {
  if (!bag(v)) return
  const ref = reference(v),
    position = rect(v.rect)
  if (!ref || !position || !bag(v.styles) || !Array.isArray(v.rules)) return
  const styles: Observation['styles'] = {}
  for (const key of styleKeys) {
    const value = text(v.styles[key], 160)
    if (value && !/(?:url|attr)\s*\(|(?:blob|data|https?|file|lyapp):/i.test(value)) styles[key] = value
  }
  const rules = v.rules.slice(0, 32).flatMap(rule)
  return {
    ...ref,
    parent: tag(v.parent),
    rect: position,
    styles,
    rules,
    limited: v.limited === true || rules.length !== v.rules.length,
    inline: v.inline === 'original' || v.inline === 'runtime' ? v.inline : 'none',
    issue: integer(v.issue, 2_000_000, 1) ? v.issue : undefined,
  }
}
function findings(v: unknown): Findings | undefined {
  if (
    !bag(v) ||
    !Array.isArray(v.items) ||
    !integer(v.width, 12000) ||
    !integer(v.height, 12000) ||
    !integer(v.layout, 12000) ||
    !integer(v.scrollWidth, 100_000_000) ||
    !integer(v.visited, 5000) ||
    !integer(v.total, 25000)
  )
    return
  const items: PageIssue[] = []
  const ids = new Set<number>()
  for (const item of v.items.slice(0, 80)) {
    if (
      !bag(item) ||
      !integer(item.node, 2_000_000, 1) ||
      ids.has(item.node) ||
      !integer(item.width, 100_000_000) ||
      !checks.some((code) => code === item.code)
    )
      continue
    const ref = reference(item)
    if (!ref) continue
    items.push({
      ...ref,
      node: item.node,
      code: item.code as CheckKind,
      width: item.width,
      textOverflow: item.code === 'overflow' && item.textOverflow === true,
    })
    ids.add(item.node)
  }
  return {
    width: v.width,
    height: v.height,
    layout: v.layout,
    scrollWidth: v.scrollWidth,
    visited: v.visited,
    total: v.total,
    limited: v.limited === true || items.length < v.total,
    items,
  }
}
export function readObservation(v: unknown): ObservationEvent | undefined {
  if (!bag(v)) return
  switch (v.kind) {
    case 'outline':
      return { kind: 'outline', rect: rect(v.rect) }
    case 'selection': {
      const selection = observation(v.selection)
      if (selection) return { kind: 'selection', selection, refresh: v.refresh === true }
      return
    }
    case 'runtime': {
      const value = v.error
      if (
        !bag(value) ||
        !integer(value.script, 1000, -1) ||
        !integer(value.line, 4_000_000) ||
        !integer(value.column, 4_000_000)
      )
        return
      const message = logText(value.text)
      if (message)
        return {
          kind: 'runtime',
          error: { text: message, script: value.script, line: value.line, column: value.column },
        }
      return
    }
    case 'findings': {
      const report = findings(v.report)
      if (report) return { kind: 'findings', report }
      return
    }
    case 'removed':
    case 'cancel':
    case 'missing':
      return { kind: v.kind }
  }
}

export function elementName(ref: ElementRef) {
  return ref.tag + (ref.id ? '#' + ref.id : '') + ref.classes.map((name) => '.' + name).join('')
}
export const issueNames: Record<CheckKind, string> = {
  overflow: '可能横向溢出',
  alt: '图片缺少替代说明',
  button: '按钮缺少名称',
  field: '表单控件缺少标签',
}
export const guidance: Record<CheckKind, string> = {
  overflow: '核对固定宽度、最小宽度、内外边距与换行。局部可滚动内容不一定有问题。',
  alt: '有信息的图片应提供与用途一致的 alt 文字。纯装饰图片可用空 alt。',
  button: '提供可见的按钮文字，或为图标按钮添加恰当的无障碍名称。',
  field: '把 label 与控件关联，或提供无障碍名称。不要只依靠占位文字。',
}
