import { flags } from '../compare'
import {
  pageKey,
  pause,
  type Grid,
  type Leaf,
  type Entry,
  type MatchData,
  type Rule,
  type Step,
} from './model'

/** The less strict key is for ordering only. A changed folio, space or
 * punctuation mark is still checked against the original extracted text. */
const folio =
  /^\s*(?:[-—·]?\s*\d{1,5}\s*[-—·]?|第\s*\d+\s*页(?:\s*[,，]?\s*[\/／共]\s*\d+\s*页?)?|(?:page\s*)?\d+\s*(?:\/|of)\s*\d+)\s*$/iu
function body(text: string) {
  const lines = text.split('\n')
  if (lines.length > 1 && folio.test(lines[0])) lines.shift()
  if (lines.length > 1 && folio.test(lines[lines.length - 1])) lines.pop()
  return lines.join('\n').trim()
}
const normalized = (s: string) => body(s).normalize('NFKC').toLowerCase().replace(/\s+/g, '')
type Features = { leaf: Leaf; value: string; grams: Uint32Array }
function describe(leaf: Leaf): Features {
  const value = normalized(leaf.text)
  const unique = new Set<number>()
  const size = Math.max(1, Math.min(value.length, 3))
  for (let i = size; i <= value.length; i++) {
    let n = 2166136261
    for (let j = i - size; j < i; j++) n = Math.imul(n ^ value.charCodeAt(j), 16777619)
    unique.add(n >>> 0)
  }
  // Deterministic, order-independent sample for long pages. This only
  // affects candidate alignment; neither exported text nor status is sampled.
  const grams = Uint32Array.from(unique).sort().slice(0, 256)
  return { leaf, value, grams }
}
function textSimilarity(a: Features, b: Features) {
  if (a.value === b.value && a.value) return 1
  const x = a.grams,
    y = b.grams
  if (!x.length || !y.length) return 0
  let i = 0,
    j = 0,
    n = 0
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      n++
      i++
      j++
    } else if (x[i] < y[j]) i++
    else j++
  }
  return (2 * n) / (x.length + y.length)
}
function identical(a?: Grid, b?: Grid) {
  return !!a && !!b && a.w === b.w && a.h === b.h && a.hash !== '' && a.hash === b.hash
}
function inkSimilarity(a?: Grid, b?: Grid) {
  if (!a || !b || !a.amount || !b.amount) return 0
  const x = a.ink,
    y = b.ink
  let common = 0
  for (let i = 0; i < x.length; i++) common += Math.min(x[i], y[i])
  return ((2 * common) / (a.amount + b.amount)) ** 2
}
function similar(a: Features, b: Features) {
  const left = a.leaf.image,
    right = b.leaf.image
  const equal = identical(left, right)
  if (equal && a.leaf.text === b.leaf.text) return 1
  if (equal) return 0.96
  if (a.value && a.value === b.value) return left && right ? 0.74 + 0.23 * inkSimilarity(left, right) : 0.92
  const words = textSimilarity(a, b)
  const enough = a.value.length >= 10 && b.value.length >= 10
  if (enough && words < 0.13) return words
  const pixels = inkSimilarity(left, right)
  const ta = Math.abs(a.leaf.w - b.leaf.w) + Math.abs(a.leaf.h - b.leaf.h) > 0.25 ? 0.94 : 1
  if (enough) return ta * (words * 0.87 + pixels * 0.13)
  if (!a.value || !b.value) return ta * pixels * 0.86
  return ta * Math.max(words * 0.84, words * 0.47 + pixels * 0.44)
}

export async function prepare(
  left: Leaf[],
  right: Leaf[],
  signal: AbortSignal,
  step: Step,
): Promise<MatchData> {
  const scores = new Float32Array(left.length * right.length)
  const leftBest = new Float32Array(left.length),
    leftSecond = leftBest.slice()
  const rightBest = new Float32Array(right.length),
    rightSecond = rightBest.slice()
  const a: Features[] = [],
    b: Features[] = []
  let last = performance.now()
  async function checkpoint(current: number) {
    if (performance.now() - last < 13) return
    step({ label: '定位对应页', current, total: left.length })
    await pause(signal)
    last = performance.now()
  }
  function update(best: Float32Array, second: Float32Array, n: number, v: number) {
    if (v >= best[n]) {
      second[n] = best[n]
      best[n] = v
    } else if (v > second[n]) second[n] = v
  }
  step({ label: '定位对应页', current: 0, total: left.length })
  for (const p of left) {
    a.push(describe(p))
    await checkpoint(0)
  }
  for (const p of right) {
    b.push(describe(p))
    await checkpoint(0)
  }
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      const score = similar(a[i], b[j])
      scores[i * b.length + j] = score
      update(leftBest, leftSecond, i, score)
      update(rightBest, rightSecond, j, score)
    }
    await checkpoint(i + 1)
  }
  signal.throwIfAborted()
  return { left, right, matrix: { scores, leftBest, leftSecond, rightBest, rightSecond } }
}

function describePair(
  a: Leaf | undefined,
  b: Leaf | undefined,
  auto: boolean,
  uncertain: boolean,
  reason: string,
): Entry {
  const issues = [...(a?.issues ?? []).map((s) => '旧版' + s), ...(b?.issues ?? []).map((s) => '新版' + s)]
  const both = !!a && !!b
  const textChanged =
    both && !a.issues.includes('文字未读出') && !b.issues.includes('文字未读出') && a.text !== b.text
  const folioChanged = textChanged && body(a.text) === body(b.text) && a.text.trim() !== b.text.trim()
  // Very long runs of numerals are not a useful signal for the shared
  // unit/condition heuristics. Keep them intact for actual text review.
  const ordinary = (s: string) => s.length <= 8000 && !/[零〇一二两三四五六七八九十百千万亿]{100}/u.test(s)
  const tags = textChanged && ordinary(a.text) && ordinary(b.text) ? flags(a.text, b.text) : []
  const sizeChanged =
    both &&
    a.w > 0 &&
    b.w > 0 &&
    (Math.abs(a.w - b.w) > 0.025 || Math.abs(a.h - b.h) > 0.025 || a.rotate !== b.rotate)
  const visible =
    a?.image?.hash && b?.image?.hash ? (identical(a.image, b.image) ? 'same' : 'different') : 'unknown'
  const shape = !a
    ? 'insert'
    : !b
      ? 'delete'
      : textChanged || sizeChanged || visible === 'different'
        ? 'edit'
        : issues.length || visible === 'unknown'
          ? 'unclear'
          : 'same'
  return {
    a,
    b,
    key: pageKey({ a: a?.n, b: b?.n }),
    shape,
    auto,
    uncertain,
    reason,
    textChanged,
    folio: folioChanged,
    tags,
    visible,
    sizeChanged,
    issues,
    noText: (!!a && !a.text) || (!!b && !b.text),
  }
}

type Indices = { i?: number; j?: number; manual?: boolean; weak?: boolean }
function section(data: MatchData, old: number[], next: number[]): Indices[] {
  const { matrix, right } = data
  const cols = next.length + 1
  const values = new Float64Array((old.length + 1) * cols)
  const direction = new Uint8Array(values.length)
  // A weighted longest common subsequence. Exact anchors beat several
  // weak replacements. No fixed displacement window after an inserted page.
  for (let i = 1; i <= old.length; i++)
    for (let j = 1; j <= next.length; j++) {
      const at = i * cols + j
      const above = values[at - cols],
        before = values[at - 1]
      const s = matrix.scores[old[i - 1] * right.length + next[j - 1]]
      const paired = s >= 0.37 ? values[at - cols - 1] + s ** 3 : 0
      if (paired > above && paired > before) {
        values[at] = paired
        direction[at] = 1
      } else if (above >= before) {
        values[at] = above
        direction[at] = 2
      } else {
        values[at] = before
        direction[at] = 3
      }
    }
  const anchors: [number, number][] = []
  let i = old.length,
    j = next.length
  while (i && j) {
    const step = direction[i * cols + j]
    if (step === 1) {
      anchors.push([--i, --j])
    } else if (step === 2) i--
    else j--
  }
  const rows: Indices[] = []
  let oi = 0,
    nj = 0
  for (const [x, y] of [...anchors.reverse(), [old.length, next.length]]) {
    // Equal-length unanchored runs are provisional pairs. They must remain
    // visibly uncertain even when their page numbers happen to be equal.
    if (x - oi === y - nj) while (oi < x) rows.push({ i: old[oi++], j: next[nj++], weak: true })
    else {
      const weak = x > oi && y > nj
      while (oi < x) rows.push({ i: old[oi++], weak })
      while (nj < y) rows.push({ j: next[nj++], weak })
    }
    if (x < old.length) rows.push({ i: old[x], j: next[y] })
    oi = x + 1
    nj = y + 1
  }
  return rows
}

/** Manual pairs form monotone anchors. One-sided rules force a gap and
 * cannot consume a second page. The cached similarity matrix stays intact. */
export function align(data: MatchData, rules: Rule[] = []): Entry[] {
  const { left, right, matrix } = data
  const lockedA = new Set<number>(),
    lockedB = new Set<number>()
  const links: { i: number; j: number }[] = []
  const oldMap = new Map(left.map((p, i) => [p.n, i])),
    nextMap = new Map(right.map((p, i) => [p.n, i]))
  for (const rule of rules) {
    const a = rule.a === undefined ? undefined : oldMap.get(rule.a)
    const b = rule.b === undefined ? undefined : nextMap.get(rule.b)
    if (
      (rule.a !== undefined && a === undefined) ||
      (rule.b !== undefined && b === undefined) ||
      (a === undefined && b === undefined)
    )
      throw Error('请输入本次对照范围内的实际页码。')
    if ((a !== undefined && lockedA.has(a)) || (b !== undefined && lockedB.has(b)))
      throw Error('该页已有手动设置，请先撤销对应设置。')
    if (a !== undefined) lockedA.add(a)
    if (b !== undefined) lockedB.add(b)
    if (a !== undefined && b !== undefined) links.push({ i: a, j: b })
  }
  links.sort((x, y) => x.i - y.i)
  if (links.some((v, i) => i > 0 && v.j <= links[i - 1].j))
    throw Error('手动配对需保持页序。换序页可以分别标为删去和新增。')
  const matches: Indices[] = []
  const until = (start: number, n: number, locked: Set<number>) =>
    Array.from({ length: n - start }, (_, i) => i + start).filter((i) => !locked.has(i))
  let i = 0,
    j = 0
  for (const link of [...links, { i: left.length, j: right.length }]) {
    const rows = section(data, until(i, link.i, lockedA), until(j, link.j, lockedB))
    for (const row of [...rows, { i: link.i, j: link.j, manual: true }]) {
      if (row.i !== undefined) while (i < row.i) matches.push({ i: i++, manual: true })
      if (row.j !== undefined) while (j < row.j) matches.push({ j: j++, manual: true })
      if (row.i !== undefined) i = row.i + 1
      if (row.j !== undefined) j = row.j + 1
      if (row.i !== left.length) matches.push(row)
    }
  }
  return matches.map((row) => {
    const { i, j } = row
    const a = i === undefined ? undefined : left[i],
      b = j === undefined ? undefined : right[j]
    if (row.manual)
      return describePair(a, b, false, false, a && b ? '手动配对' : a ? '手动删页标记' : '手动增页标记')
    if (i === undefined || j === undefined || !a || !b) {
      const peak = i !== undefined ? matrix.leftBest[i] : matrix.rightBest[j!]
      const unclear = !!row.weak || peak > 0.76 || !!a?.issues.length || !!b?.issues.length
      return describePair(
        a,
        b,
        true,
        unclear,
        peak > 0.76
          ? '另一版有相似页，可能换序或重复'
          : row.weak
            ? '相邻页无法可靠配对'
            : '另一版未找到顺序对应页',
      )
    }
    const score = matrix.scores[i * right.length + j]
    const repeated = Math.max(matrix.leftSecond[i], matrix.rightSecond[j]) >= score - 0.016
    const stronger = Math.max(matrix.leftBest[i], matrix.rightBest[j]) > score + 0.08
    const little = !a.text && !b.text && !identical(a.image, b.image)
    const uncertain = !!row.weak || repeated || stronger || little || score < 0.61
    const reason = row.weak
      ? '内容相似度低，暂按页序配对'
      : stronger
        ? '存在更相似的跨序页面'
        : repeated
          ? '有重复或近似页面'
          : little
            ? '无提取文字，按画面相似度暂配'
            : score < 0.61
              ? '相似线索有限'
              : score >= 0.999 && !!a.text
                ? '文字及取样画面吻合'
                : identical(a.image, b.image)
                  ? '取样画面吻合'
                  : '综合文字、画面与页序'
    return describePair(a, b, true, uncertain, reason)
  })
}
