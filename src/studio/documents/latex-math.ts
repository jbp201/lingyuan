import { renderToString } from 'katex'
import type { Equation } from './typesetting'

// This package is meant to be editable. Only known maths commands become active TeX, while
// unrecognised input is kept literally in the manuscript and in the generated Markdown backup.
const commands = new Set(
  (
    'frac dfrac tfrac binom dbinom tbinom sqrt sum prod coprod int iint iiint oint bigcup bigcap bigvee bigwedge bigoplus bigotimes bigodot ' +
    'lim liminf limsup min max inf sup exp log ln lg sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth det dim arg hom ker gcd Pr ' +
    'begin end left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr limits nolimits text textrm textbf textit operatorname ' +
    'mathrm mathbf mathit mathsf mathrm mathtt mathcal mathbb mathfrak boldsymbol displaystyle textstyle scriptstyle scriptscriptstyle ' +
    'hat widehat bar vec dot ddot dddot tilde widetilde acute grave check breve overline underline overbrace underbrace overset underset stackrel ' +
    'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega ' +
    'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega partial nabla infty ell imath jmath hbar Re Im aleph emptyset varnothing forall exists nexists neg lnot land lor ' +
    'pm mp times div cdot circ bullet ast star cap cup sqcap sqcup vee wedge setminus oplus ominus otimes odot oslash perp parallel mid vert Vert lvert rvert lVert rVert ' +
    'langle rangle lceil rceil lfloor rfloor lbrace rbrace le ge leq geq leqslant geqslant neq ne approx sim simeq equiv propto ll gg prec succ in notin ni subset supset subseteq supseteq ' +
    'to gets rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow longrightarrow longleftarrow Longrightarrow mapsto implies iff ' +
    'ldots cdots vdots ddots dots dotsb dotsc quad qquad thinspace colon therefore because angle triangle prime mod pmod bmod not ' +
    'arctan cdotp dotsm dotsi congr leadsto stackrel boxed tag label nonumber notag'
  ).split(/\s+/),
)
const blocks = new Set([
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'matrix',
  'smallmatrix',
  'array',
  'cases',
  'aligned',
  'alignedat',
  'split',
  'gathered',
])
export function texFormula(eq: Equation): { tex?: string; reason?: string } {
  const { source, display } = eq
  if (eq.problem && !/^暂不支持 (align|gather)/.test(eq.problem)) return { reason: eq.problem }
  if (source.length > 12000) return { reason: '单个公式过长。' }
  if (/\^\^|[\u0000-\u0008]|(?:^|[^\\])[%#$]/.test(source)) return { reason: '公式含未转义的特殊字符。' }
  const names: string[] = []
  let depth = 0
  for (const match of source.matchAll(/\\(?:[a-zA-Z]+|.)|[{}]/g)) {
    const word = match[0]
    if (word === '{') {
      depth++
      continue
    }
    if (word === '}') {
      if (--depth < 0) break
      continue
    }
    const command = word.slice(1)
    if (command.length === 1 && /^[,;:! \\/%#$&_{}|]$/.test(command)) continue
    if (!commands.has(command)) return { reason: '保留未识别命令 ' + word + ' 的源码。' }
    if (command === 'begin' || command === 'end') {
      const name = source.slice(match.index! + word.length).match(/^\s*\{([a-zA-Z]+)\}/)?.[1]
      if (!name || !blocks.has(name)) return { reason: '排版环境需要人工确认。' }
      if (command === 'begin') names.push(name)
      else if (names.pop() !== name) return { reason: '公式环境没有匹配。' }
    }
  }
  if (depth !== 0 || names.length || source.endsWith('\\')) return { reason: '括号或环境未闭合。' }
  const block = eq.raw.match(/^\\begin\{((?:align|gather)\*?)\}/)?.[1]
  if (!block) {
    try {
      renderToString(source, {
        output: 'mathml',
        displayMode: display,
        throwOnError: true,
        strict: false,
        trust: false,
        maxExpand: 400,
        maxSize: 40,
      })
    } catch {
      return { reason: '公式语法或参数需核对，保留源码文字。' }
    }
  }
  if (block) return { tex: '\\begin{' + block + '}\n' + source + '\n\\end{' + block + '}' }
  return { tex: display ? '\\[' + source + '\\]' : '\\(' + source + '\\)' }
}
