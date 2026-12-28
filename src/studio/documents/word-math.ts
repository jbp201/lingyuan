import { BuilderElement, Math as OfficeMath, MathRun, type MathRunOptions, type XmlComponent } from 'docx'
import type { Equation } from './typesetting'

// Build only known OMML tags. No user-controlled XML fragments are inserted into the package.
const box = (tag: string, children: XmlComponent[]) => new BuilderElement({ name: 'm:' + tag, children })
const prop = (name: string, value: string | number) =>
  new BuilderElement({
    name: 'm:' + name,
    attributes: { val: { key: 'm:val', value } },
  })
class EquationRun extends OfficeMath {
  constructor(elements: XmlComponent[]) {
    super({ children: [] })
    this.root.push(...elements)
  }
}
function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason)
}
function text(node: Element) {
  return node.textContent || ''
}
const members = (node: Element) => Array.from(node.children)
const large = /^[∑∏∐∫∬∭∮∯∰⋃⋂⋁⋀⨁⨂⨀]$/u
const breaker = /^(?:=|<|>|≤|≥|≠|≈|≡|∼|⇒|→|⇔|⇐|,|;|:|±|∓|\+|−|-)$/u
const open = /^[([{⟨]$/u
const close = /^[)\]}⟩]$/u
type Operator = { character: string; lower?: Element; upper?: Element; stacked: boolean }

function operator(node: Element): Operator | undefined {
  const tag = node.localName
  const [base, first, second] = members(node)
  const core = tag === 'mo' ? node : base
  if (!core || core.localName !== 'mo' || !large.test(text(core))) return
  const result: Operator = { character: text(core), stacked: tag.includes('under') || tag === 'mover' }
  switch (tag) {
    case 'mo':
      return result
    case 'msub':
    case 'munder':
      return { ...result, lower: first }
    case 'msup':
    case 'mover':
      return { ...result, upper: first }
    case 'msubsup':
    case 'munderover':
      return { ...result, lower: first, upper: second }
  }
}
function operatorBox(info: Operator, operand: XmlComponent[]) {
  const properties = [prop('chr', info.character), prop('limLoc', info.stacked ? 'undOvr' : 'subSup')]
  if (!info.lower) properties.push(prop('subHide', 1))
  if (!info.upper) properties.push(prop('supHide', 1))
  return box('nary', [
    box('naryPr', properties),
    box('sub', info.lower ? visit(info.lower) : []),
    box('sup', info.upper ? visit(info.upper) : []),
    box('e', operand),
  ])
}

function sequence(list: Element[]): XmlComponent[] {
  const result: XmlComponent[] = []
  for (let i = 0; i < list.length; i++) {
    const current = list[i]
    const info = operator(current)
    if (!info) {
      result.push(...visit(current))
      continue
    }
    // MathML exposes a big operator and its argument as siblings. Give Word an editable operand
    // up to the next top-level relation, punctuation or separate additive term.
    let end = i + 1,
      depth = 0
    while (end < list.length) {
      const next = list[end]
      if (next.localName === 'mo') {
        const glyph = text(next)
        if (close.test(glyph)) {
          if (!depth) break
          depth--
        }
        if (open.test(glyph)) depth++
        if (!depth && breaker.test(glyph) && end > i + 1) break
      }
      end++
    }
    result.push(operatorBox(info, sequence(list.slice(i + 1, end))))
    i = end - 1
  }
  return result
}

function fence(left: string, right: string, children: XmlComponent[]) {
  return box('d', [
    box('dPr', [prop('begChr', left), prop('endChr', right), prop('grow', 1)]),
    box('e', children),
  ])
}
function matrix(table: Element): XmlComponent {
  const rows = members(table)
  const columns = rows[0]?.childElementCount || 0
  check(
    rows.length > 0 && rows.length <= 60 && columns > 0 && columns <= 32,
    '矩阵为空或尺寸超过 60 行、32 列。',
  )
  check(
    rows.every((row) => row.localName === 'mtr' && row.childElementCount === columns),
    '矩阵各行的列数不一致。',
  )
  check(!table.hasAttribute('columnlines') && !table.hasAttribute('rowlines'), '带分割线的数组暂保留源码。')
  const align = (table.getAttribute('columnalign') || 'center').split(/\s+/)
  const specs = Array.from({ length: columns }, (_, i) => {
    const justification = align[i] || align.at(-1) || 'center'
    check(['center', 'left', 'right'].includes(justification), '矩阵对齐方式暂不支持。')
    return box('mc', [box('mcPr', [prop('count', 1), prop('mcJc', justification)])])
  })
  const content = rows.map((row) =>
    box(
      'mr',
      members(row).map((cell) => {
        check(cell.localName === 'mtd' && !cell.hasAttribute('columnspan'), '暂不支持合并矩阵单元格。')
        return box('e', sequence(members(cell)))
      }),
    ),
  )
  return box('m', [
    box('mPr', [prop('baseJc', 'center'), prop('plcHide', 1), box('mcs', specs)]),
    ...content,
  ])
}

function literal(element: Element): XmlComponent[] {
  const entry = text(element)
  if (entry === '\u2061' || !entry) return []
  const variant = element.getAttribute('mathvariant')
  const styles: Record<string, Partial<MathRunOptions>> = {
    normal: { style: 'plain' },
    italic: { style: 'italic' },
    bold: { style: 'bold' },
    'bold-italic': { style: 'boldItalic' },
    'double-struck': { script: 'doubleStruck' },
    script: { script: 'script' },
    fraktur: { script: 'fraktur' },
    'sans-serif': { script: 'sansSerif' },
    monospace: { script: 'monospace' },
  }
  if (variant) check(Object.hasOwn(styles, variant), '暂不能转换数学字体 ' + variant + '。')
  const style: Partial<MathRunOptions> = variant
    ? styles[variant]
    : element.localName === 'mtext'
      ? { normalText: true }
      : element.localName === 'mi' && Array.from(entry).length > 1
        ? { style: 'plain' }
        : {}
  return [new MathRun({ text: entry, ...style })]
}

function visit(element: Element): XmlComponent[] {
  const tag = element.localName
  const children = members(element)
  const args = (type: string, i: number) => {
    check(children[i], '公式缺少参数。')
    return box(type, visit(children[i]))
  }
  const op = operator(element)
  if (op) return [operatorBox(op, [])]
  switch (tag) {
    case 'mi':
    case 'mn':
    case 'mo':
    case 'mtext':
      return literal(element)
    case 'mrow': {
      const first = children[0],
        last = children.at(-1)
      const left = first?.getAttribute('fence') === 'true'
      const right = children.length > 1 && last?.getAttribute('fence') === 'true'
      if (left || right) {
        return [
          fence(
            left ? text(first) : '',
            right ? text(last!) : '',
            sequence(children.slice(left ? 1 : 0, right ? -1 : undefined)),
          ),
        ]
      }
      return sequence(children)
    }
    case 'mstyle':
      check(
        !element.hasAttribute('mathcolor') && !element.hasAttribute('mathbackground'),
        '着色公式需人工确认颜色。',
      )
      return sequence(children)
    case 'mspace':
      return [new MathRun({ text: '\u2009', normalText: true })]
    case 'mfrac': {
      const line = element.getAttribute('linethickness')
      const props = line && parseFloat(line) === 0 ? [box('fPr', [prop('type', 'noBar')])] : []
      return [box('f', [...props, args('num', 0), args('den', 1)])]
    }
    case 'msqrt':
      return [
        box('rad', [box('radPr', [prop('degHide', 1)]), box('deg', []), box('e', sequence(children))]),
      ]
    case 'mroot':
      return [box('rad', [args('deg', 1), args('e', 0)])]
    case 'msup':
      return [box('sSup', [args('e', 0), args('sup', 1)])]
    case 'msub':
      return [box('sSub', [args('e', 0), args('sub', 1)])]
    case 'msubsup':
      return [box('sSubSup', [args('e', 0), args('sub', 1), args('sup', 2)])]
    case 'mover':
    case 'munder': {
      const upper = tag === 'mover'
      const glyph = children[1] ? text(children[1]) : ''
      if (['ˉ', '‾', '¯', '_', '̲'].includes(glyph))
        return [box('bar', [box('barPr', [prop('pos', upper ? 'top' : 'bot')]), args('e', 0)])]
      if (element.getAttribute('accent') === 'true') {
        const accents: Record<string, string> = {
          '^': '\u0302',
          '~': '\u0303',
          '˙': '\u0307',
          '¨': '\u0308',
          '→': '\u20d7',
          '⃗': '\u20d7',
          '´': '\u0301',
          ˇ: '\u030c',
        }
        check(upper && Object.hasOwn(accents, glyph), '暂不能转换此重音或跨字符装饰。')
        return [box('acc', [box('accPr', [prop('chr', accents[glyph])]), args('e', 0)])]
      }
      return [box(upper ? 'limUpp' : 'limLow', [args('e', 0), args('lim', 1)])]
    }
    case 'mtable':
      return [matrix(element)]
    default:
      throw new Error('暂不能转换 MathML 结构 ' + tag + '。')
  }
}

function issue(source: string) {
  const environment = source
    .match(/\\begin\{([^}]+)\}/g)
    ?.find((value) => !/^\\begin\{(?:[pbBvV]?matrix|smallmatrix|cases|array)\}$/.test(value))
  if (environment) return '暂不能将 ' + environment.slice(7, -1) + ' 环境转换为 Word 公式。'
  const custom = source.match(
    /\\(?:tag|label|ref|eqref|href|url|includegraphics|color|textcolor|html[A-Za-z]+|rule|phantom|hphantom|vphantom|smash|def|newcommand|renewcommand)\b/,
  )
  if (custom) return '暂不能转换命令 ' + custom[0] + '。'
}

export function nativeFormula(eq: Equation, render: typeof import('katex').renderToString): OfficeMath {
  const reason = eq.problem || issue(eq.source)
  if (reason) throw new Error(reason)
  check(eq.source.length <= 12000, '单个公式超过 12,000 个字符。')
  const markup = render(eq.source, {
    output: 'mathml',
    displayMode: eq.display,
    strict: false,
    throwOnError: true,
    trust: false,
    maxExpand: 400,
    maxSize: 40,
  })
  const doc = new DOMParser().parseFromString(markup, 'application/xml')
  const semantics = doc.getElementsByTagNameNS('http://www.w3.org/1998/Math/MathML', 'semantics')[0]
  const expression = semantics?.firstElementChild
  check(expression && !doc.querySelector('parsererror'), '无法解析公式的数学结构。')
  check(expression.getElementsByTagName('*').length <= 3200, '表达式层次过多，请分拆为较短公式。')
  const nodes = visit(expression)
  check(nodes.length, '没有可转换的数学表达式。')
  return new EquationRun(nodes)
}
