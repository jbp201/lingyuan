import { BuilderElement, Math as OfficeMath, MathRun, type XmlComponent } from 'docx'
import type { Equation } from './typesetting'

import { formulaTree, type MathPart } from './office-math'
function convert(item: MathPart): XmlComponent {
  if (item.kind === 'run') return new MathRun(item.options)
  if (item.kind === 'prop')
    return new BuilderElement({
      name: 'm:' + item.tag,
      attributes: { val: { key: 'm:val', value: item.value } },
    })
  return new BuilderElement({ name: 'm:' + item.tag, children: item.children.map(convert) })
}
class EquationRun extends OfficeMath {
  constructor(elements: XmlComponent[]) {
    super({ children: [] })
    this.root.push(...elements)
  }
}
export function nativeFormula(eq: Equation, render: typeof import('katex').renderToString): OfficeMath {
  return new EquationRun(formulaTree(eq, render).map(convert))
}
