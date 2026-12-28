import { math, runText, word, words } from './word-xml'

const symbols: Record<string, string> = {
  '−': '-',
  α: '\\alpha ',
  β: '\\beta ',
  γ: '\\gamma ',
  Γ: '\\Gamma ',
  δ: '\\delta ',
  Δ: '\\Delta ',
  ϵ: '\\epsilon ',
  ε: '\\varepsilon ',
  θ: '\\theta ',
  Θ: '\\Theta ',
  λ: '\\lambda ',
  Λ: '\\Lambda ',
  μ: '\\mu ',
  π: '\\pi ',
  ρ: '\\rho ',
  σ: '\\sigma ',
  Σ: '\\Sigma ',
  φ: '\\varphi ',
  ϕ: '\\phi ',
  τ: '\\tau ',
  Ω: '\\Omega ',
  ω: '\\omega ',
  ξ: '\\xi ',
  η: '\\eta ',
  '∞': '\\infty ',
  '→': '\\to ',
  '∂': '\\partial ',
  '∇': '\\nabla ',
  '∈': '\\in ',
  '≠': '\\ne ',
  '≤': '\\le ',
  '≥': '\\ge ',
  '≈': '\\approx ',
  '±': '\\pm ',
  '×': '\\times ',
  '÷': '\\div ',
  '⋅': '\\cdot ',
  '·': '\\cdot ',
  '…': '\\ldots ',
  '⋯': '\\cdots ',
  '∑': '\\sum ',
  '∫': '\\int ',
  '∬': '\\iint ',
  '∭': '\\iiint ',
  '∏': '\\prod ',
  '∮': '\\oint ',
  '⋂': '\\bigcap ',
  '⋃': '\\bigcup ',
  '∪': '\\cup ',
  '∩': '\\cap ',
  '≡': '\\equiv ',
  '∝': '\\propto ',
  '∅': '\\emptyset ',
  '∀': '\\forall ',
  '∃': '\\exists ',
  '\u2009': '\\,',
  '\u2061': '',
  '\u00a0': '~',
  '∣': '|',
  '‖': '\\Vert ',
  '{': '\\{',
  '}': '\\}',
  _: '\\_',
  '^': '\\hat{}',
  '#': '\\#',
  '%': '\\%',
  $: '\\$',
  '&': '\\&',
  '\\': '\\backslash ',
}
const token = (value: string) => Array.from(value, (c) => symbols[c] ?? c).join('')
const content = (n: Element) => Array.from(n.children).filter((child) => child.namespaceURI === math)
const child = (n: Element, name: string) => content(n).find((c) => c.localName === name)
const property = (n: Element, group: string, key: string, defaultValue = '') => {
  const container = child(n, group)
  return container ? (child(container, key)?.getAttributeNS(math, 'val') ?? defaultValue) : defaultValue
}
const body = (n: Element) => content(n).map(convert).join('')
const plain = (n: Element) =>
  Array.from(n.getElementsByTagNameNS(math, 't'))
    .map((t) => t.textContent || '')
    .join('')
const styled = (name: string, text: string) => '\\' + name + '{' + text + '}'
const operators = /^(?:sin|cos|tan|log|ln|exp|lim|sup|inf|det|min|max|arcsin|arccos|cot|sec)$/

function convert(n: Element): string {
  const part = (key: string) => {
    const found = child(n, key)
    return found ? body(found) : ''
  }
  const field = (key: string) => '{' + part(key) + '}'
  const index = (key: string, mark: string) => (part(key) ? mark + field(key) : '')
  const prop = (key: string, fallback?: string) => property(n, n.localName + 'Pr', key, fallback)
  switch (n.localName) {
    case 'r': {
      const raw = plain(n)
      if (!raw.trim()) return token(raw)
      const value = token(raw)
      const style = prop('sty'),
        script = prop('scr')
      if (script === 'double-struck') return styled('mathbb', value)
      if (script === 'script') return styled('mathcal', value)
      if (script === 'fraktur') return styled('mathfrak', value)
      if (style === 'b' || style === 'bi') return styled('mathbf', value)
      if (operators.test(raw)) return '\\' + raw + ' '
      if (prop('nor') === '1' || /\p{Script=Han}/u.test(raw)) return styled('text', value)
      return style === 'p' && /^[a-z]+$/i.test(raw) ? styled('mathrm', value) : value
    }
    case 'f':
      return prop('type') === 'noBar'
        ? '\\genfrac{}{}{0pt}{}' + field('num') + field('den')
        : '\\frac' + field('num') + field('den')
    case 'rad':
      return '\\sqrt' + (part('deg') ? '[' + part('deg') + ']' : '') + field('e')
    case 'sSup':
    case 'sSub':
    case 'sSubSup':
      return field('e') + index('sub', '_') + index('sup', '^')
    case 'nary':
      return token(prop('chr', '∫')) + index('sub', '_') + index('sup', '^') + field('e')
    case 'limLow':
      return part('e') + '_' + field('lim')
    case 'limUpp':
      return part('e') + '^' + field('lim')
    case 'func':
      return part('fName') + ' ' + field('e')
    case 'bar':
      return styled(prop('pos', 'top') === 'bot' ? 'underline' : 'overline', part('e'))
    case 'acc': {
      const accents: Record<string, string> = {
        '\u0302': 'hat',
        '\u0303': 'tilde',
        '\u0307': 'dot',
        '\u0308': 'ddot',
        '\u20d7': 'vec',
        '\u0301': 'acute',
        '\u030c': 'check',
      }
      const mark = prop('chr')
      return accents[mark] ? styled(accents[mark], part('e')) : part('e') + token(mark)
    }
    case 'm': {
      const rows = content(n).filter((child) => child.localName === 'mr')
      const matrix = rows
        .map((row) =>
          content(row)
            .filter((cell) => cell.localName === 'e')
            .map(body)
            .join(' & '),
        )
        .join(' \\\\ ')
      return '\\begin{matrix}' + matrix + '\\end{matrix}'
    }
    case 'd': {
      const left = prop('begChr', '('),
        right = prop('endChr', ')')
      const cells = content(n).filter((c) => c.localName === 'e')
      const inner = cells.map(body).join(token(prop('sepChr', '|')))
      const matching: Record<string, string> = {
        '()': 'pmatrix',
        '[]': 'bmatrix',
        '{}': 'Bmatrix',
        '||': 'vmatrix',
        '‖‖': 'Vmatrix',
        '{': 'cases',
      }
      const name = matching[left + right]
      if (name && inner.startsWith('\\begin{matrix}') && inner.endsWith('\\end{matrix}'))
        return inner.replaceAll('{matrix}', '{' + name + '}')
      if (left === '(' && right === ')' && inner.startsWith('\\genfrac{}{}{0pt}{}'))
        return inner.replace('\\genfrac{}{}{0pt}{}', '\\binom')
      return '\\left' + (token(left) || '.') + inner + '\\right' + (token(right) || '.')
    }
    case 'eqArr':
      return (
        '\\begin{aligned}' +
        content(n)
          .filter((c) => c.localName === 'e')
          .map(body)
          .join(' \\\\ ') +
        '\\end{aligned}'
      )
    default:
      return n.localName.endsWith('Pr') ? '' : n.children.length ? body(n) : token(n.textContent || '')
  }
}

export const formulaSource = (expression: Element) => body(expression).trim()
export function mathToText(doc: Document) {
  let count = 0
  for (const equation of Array.from(doc.getElementsByTagNameNS(math, 'oMath'))) {
    const parent = equation.parentElement
    if (!parent) continue
    const display =
      parent.localName === 'oMathPara' ||
      (parent.localName === 'p' && !words(parent, 't').some((t) => t.textContent?.trim()))
    const delimiter = display ? '$$' : '$'
    const text = body(equation).trim()
    equation.replaceWith(runText(doc, delimiter + (text || '\\text{公式需核对}') + delimiter))
    count++
  }
  for (const paragraph of Array.from(doc.getElementsByTagNameNS(math, 'oMathPara'))) {
    const runs = Array.from(paragraph.children).filter((n) => n.namespaceURI === word)
    if (paragraph.parentElement?.localName === 'p') paragraph.replaceWith(...runs)
    else {
      const p = doc.createElementNS(word, 'w:p')
      p.append(...runs)
      paragraph.replaceWith(p)
    }
  }
  return count
}
