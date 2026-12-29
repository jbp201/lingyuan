import { asRanges } from '../scan/ranges'
import { maxParts } from '../assemble/pages'
import {
  compilePlan,
  pageNumbers,
  segments,
  maxExpression,
  type Block,
  type Input,
  type Request,
} from './plan'

const syntax = '暂时不能在本机准确理解。请改用页码写法，例如 A:1-3; B:2@90。多份结果用 | 分开。'
const positive = (n: number) => Number.isSafeInteger(n) && n > 0
function numeral(text: string) {
  const digits = '零一二三四五六七八九'
  const clean = text.replaceAll('两', '二').replaceAll('〇', '零')
  if (clean === '十') return '10'
  if (/^[零一二三四五六七八九]+$/.test(clean)) return [...clean].map((c) => digits.indexOf(c)).join('')
  if (
    !/^(?:[一二三四五六七八九]千)?(?:零?[一二三四五六七八九]百)?(?:零?[一二三四五六七八九]?十)?(?:零?[一二三四五六七八九])?$/.test(
      clean,
    )
  )
    return text
  let total = 0,
    last = 0
  for (const c of clean) {
    const rank = c === '十' ? 10 : c === '百' ? 100 : c === '千' ? 1000 : 0
    if (rank) {
      total += (last || 1) * rank
      last = 0
    } else last = digits.indexOf(c)
  }
  return String(total + last)
}
const cleaned = (text: string) =>
  text
    .normalize('NFKC')
    .trim()
    .replace(/^((?:麻烦|请先|请你|请|帮我|给我|麻烦你|帮忙)\s*)+/, '')
    .replace(/\bPDF\b/gi, '')
    .replace(/[。！!？?]$/, '')
    .replace(/([零〇一二两三四五六七八九十百千]+)(?=页|份|个|张|本|到|至|[,、-])/g, numeral)
    .replace(/\s*([A-Za-z])\s*:\s*/g, '$1:')
    .replace(/[\t ]+/g, '')
    .replace(/^把|^将/, '')
    .replace(/[。!？?]$/, '')
    .replace(/(?:合并到一起|合到一起|合在一起|拼到一起|拼在一起|合在一处)$/, '合并')
    .replace(/([a-z])(?:号文件|文件|原件|文档)(?![a-z])/gi, '$1')
    .replace(/(?:原件|文件|文档)(?=[a-z](?:$|[^a-z]))/gi, '')
    .replace(/^(?:从|在)([a-z])的?(?=第[\d、,]+页(?:之|以)?后)/i, '$1在')
    .replace(/[,、]?(?:其他|其它|其余)(?:页面?|页码)?(?:保持)?不变$/, '')
    .replace(/((?:顺|逆)时针)(?=\d+(?:度|°)$)/, '$1旋转')
    .replace(/^(顺时针|逆时针|向左|向右)?(?:旋转|转动)(.+?页)(\d+)(度|°)$/, '$2$1旋转$3$4')
    .replace(/[–—~至到]/g, '-')
const everything = (inputs: Input[]): Block[] => inputs.map((s) => ({ source: s.id, pages: '*' }))
function choose(inputs: Input[], id?: string) {
  if (!id && inputs.length > 1) throw Error('这里有多份 PDF，请在页码前写文件代号，如 A:1-3。')
  const source = id ? inputs.find((s) => s.id === id.toUpperCase()) : inputs[0]
  if (!source) throw Error('找不到这个文件代号，请核对文件列表。')
  return source
}
function range(raw: string, source: Input) {
  const value = raw
    .replace(/^(?:提取|只保留|仅保留|保留|取出|只要|仅取|取|选取|选中)/, '')
    .replace(/^的/, '')
    .replace(/^(.+?)(?:去掉|删除|删掉|移除)$/, '!$1')
    .replace(/(?:提取出来|取出来|单独导出|提取|取出)$/, '')
    .replace(/^所有(?=(?:奇数|偶数|单数|双数)页$)/, '')
  if (/^(?:全部页?|全本|所有页?|整份|\*|all)$/i.test(value)) return '*'
  if (/^(?:倒序|反序|逆序)(?:排列)?$/.test(value)) return 'last-1'
  if (/^(?:奇数|偶数|单数|双数)页$/.test(value))
    return value.startsWith('奇') || value.startsWith('单') ? 'odd' : 'even'
  const remove = /^(?:去掉|去除|移除|删除|删掉|排除|不要|!)/.test(value)
  const fields = value
    .replace(/^(?:去掉|去除|移除|删除|删掉|排除|不要|!)/, '')
    .replace(/(?:倒数第1页|最后1页|尾页|末页|封底)/g, 'last')
    .replace(/最后(?=\d)/g, '后')
    .replace(/(?:首页|首张|封面|第一页)/g, '1')
    .replace(/第(?=\d)/g, '')
    .replace(/(\d)页/g, '$1')
    .replace(/(?:然后|接着|再|和|与|及|、)/g, ',')
  const numbers = fields.split(',').map((token) => {
    const cut = token.match(/^(前|后|倒数)(?:第)?(\d+)$/)
    if (!cut) return token
    const n = Number(cut[2])
    if (!positive(n) || n > source.count)
      throw Error('文件 ' + source.id + ' 只有 ' + source.count + ' 页，请核对页数。')
    return cut[1] === '前'
      ? '1-' + n
      : cut[1] === '后'
        ? source.count - n + 1 + '-' + source.count
        : String(source.count - n + 1)
  })
  return (remove ? '!' : '') + numbers.join(',')
}
function turn(angle: string, direction?: string) {
  const degrees = Number(angle)
  if (![0, 90, 180, 270].includes(degrees)) throw Error('只支持按 90°、180° 或 270° 旋转。')
  return direction === '逆时针' || direction === '向左' || direction === '左'
    ? (360 - degrees) % 360
    : degrees
}
function block(raw: string, inputs: Input[]): Block {
  if (!raw) throw Error('页码段为空，请检查分隔符。')
  let token = raw.replace(/^(?:先|再|接着|然后)/, '')
  const rotation = token.match(
    /(?:@|(?:并|再|并且)?(顺时针|逆时针|向左|向右|左|右)?(?:旋转|转动|转))(\d+)(?:度|°)?$/,
  )
  const rotate = rotation ? turn(rotation[2], rotation[1]) : 0
  if (rotation) token = token.slice(0, rotation.index)
  token = token
    .replace(/^(?:文件|原件)(?=[a-z])/i, '')
    .replace(/^(?:提取|保留|仅保留|只保留|取出|只要|仅取|选取|取)(?=[a-z])/i, '')
  if (/^[a-z][：:的]$/i.test(token)) throw Error('文件代号后缺少页码。全部页面可用 * 表示。')
  const match = token.match(/^([a-z])(?=$|:|[^a-z])/i)
  const source = choose(inputs, match?.[1])
  if (match) token = token.slice(1).replace(/^[:的]/, '')
  const pages = token ? range(token, source) : match ? '*' : ''
  if (!pages) throw Error(syntax)
  return { source: source.id, pages, rotate }
}

function rotationOnly(text: string, inputs: Input[]): Block[] | undefined {
  if (/[;|+@]|(?:提取|选取|只要|截取)/.test(text)) return
  const match = text.match(
    /^(.*?)(顺时针|逆时针|向左|向右|左|右)?(?:旋转|转动|转)(\d+)(?:度|°)?(?:[,、]?(?:其余|其它|其他)(?:页面?|页码)?(?:保持)?不变)?$/,
  )
  if (!match) return
  const angle = turn(match[3], match[2])
  if (!match[1] || /^(全部|所有)(?:文件|页|页面)?$/.test(match[1]))
    return everything(inputs).map((b) => ({ ...b, rotate: angle }))
  const item = block(match[1].replace(/[,、]$/, ''), inputs)
  const input = choose(inputs, item.source)
  const target = new Set(pageNumbers(input, item.pages))
  if (!target.size) throw Error('没有需要旋转的页面。')
  return segments(
    Array.from({ length: input.count }, (_, i) => ({
      id: input.id + ':' + (i + 1),
      source: input.id,
      n: i + 1,
      turn: target.has(i + 1) ? angle : 0,
    })),
  )
}

function movePages(text: string, inputs: Input[]): Block[] | undefined {
  const m = text.match(
    /^([a-z])?的?(.+?)(?:移动|移|放|挪|调|排)(?:在|-)(?:最?(前|后)(?:面)?|(开头|末尾)|第?(\d+)页?(前|后)?(?:面)?)$/i,
  )
  if (!m) return
  const input = choose(inputs, m[1])
  const chosen = pageNumbers(input, range(m[2], input))
  if (!chosen.length) throw Error('请选择需要移动的原页。')
  const ids = new Set(chosen)
  const rest = pageNumbers(input, '*').filter((n) => !ids.has(n))
  let to = m[3] === '前' || m[4] === '开头' ? 0 : rest.length
  if (m[5]) {
    const n = Number(m[5])
    if (m[6]) {
      to = rest.indexOf(n)
      if (to === -1) throw Error('目标页必须在原件范围内，且不在移动的页中。')
      if (m[6] === '后') to++
    } else {
      if (!positive(n) || n > rest.length + 1) throw Error('指定的新位置超出整理后的页数。')
      to = n - 1
    }
  }
  rest.splice(to, 0, ...chosen)
  return [{ source: input.id, pages: asRanges(rest) }]
}
function entire(raw: string, inputs: Input[]) {
  const prefix = raw.match(/^(?:合并|拼接)(?:这)?(\d+)(?:份|个|本)(?:文件|文档|原件)?$/)
  const suffix = raw.match(
    /^(?:全部|所有|这些|当前|所选|(?:这)?(\d+)(?:个|份|本))?(?:文件|文档|原件)?(?:按(?:当前|原有|原|添加|文件|给定|所选)?顺序|依次)?(?:合并|合成|拼成|拼接|整合|并成)(?:成|为)?(?:1份|1个|单份)?(?:文件|文档)?$/,
  )
  if (!prefix && !suffix) return
  const count = prefix?.[1] ?? suffix?.[1]
  if (count && Number(count) !== inputs.length)
    throw Error('要求中提到 ' + count + ' 份文件，但列表中有 ' + inputs.length + ' 份。请先核对。')
  return everything(inputs)
}
function selection(raw: string, inputs: Input[]): Block[] {
  const rotation = rotationOnly(raw, inputs)
  if (rotation) return rotation
  const order = raw.match(/^([a-z])(?:放在|排在|移至|放-|排-|移-)([a-z])(?:的)?(前|后)(?:面)?$/i)
  if (order) {
    const moving = choose(inputs, order[1]),
      target = choose(inputs, order[2])
    if (moving === target) throw Error('请给出两个不同的文件代号。')
    const list = inputs.filter((input) => input !== moving)
    list.splice(list.indexOf(target) + (order[3] === '后' ? 1 : 0), 0, moving)
    return everything(list)
  }
  const complete = entire(raw, inputs)
  if (complete) return complete
  const each = raw.match(
    /^(?:从)?(?:每(?:个|份|1份|1个)|各|所有)(?:文件|原件|文档)?(?:的|中)?(?:各|分别)?(?:提取|取|选取|保留|只要|只取|仅保留)?(.+?)[,、]?(?:并|然后|再|后)?((?:分别|各自|单独)(?:导出|保存|另存)|(?:合并|合成|拼接|合订)(?:成|为)?(?:1份|1个)?(?:文件)?)$/,
  )
  if (each) {
    const separate = /^(分别|各自|单独)/.test(each[2])
    return inputs.map((s, i) => ({ source: s.id, pages: range(each[1], s), newPart: separate && i > 0 }))
  }
  const moved = movePages(raw, inputs)
  if (moved) return moved
  const all = raw.replace(
    /^(?:(?:按|依照)(?:当前|添加|现有|所选|文件|所示)?顺序)?(?:合并|拼接|组合)(?:所有|全部|这些)?(?:文件|原件)?$/,
    '全部',
  )
  if (/^(?:按顺序合并|合并为一份|全部合并|全部|合并全部文件|全部文件|所有文件|合并成1份)$/.test(all))
    return everything(inputs)
  if (/^(?:按来源拆分|每个文件1份|每份原件单独导出)$/.test(raw))
    return everything(inputs).map((b, i) => ({ ...b, newPart: i > 0 }))
  let text = raw
    .replace(/^(?:合并|拼接|按顺序合并)/, '')
    .replace(
      /(?:[,、;]?(?:然后|再|并|合在)?(?:按顺序)?(?:合并|拼接|合成|整合|拼成|合并成|合并为)(?:为|成)?(?:1份|1个|单份|一份|一个)?(?:文件)?)$/,
      '',
    )
    .replace(/^按(?=[a-z])/i, '')
    .replace(/的?顺序$/, '')
  if (!text) throw Error(syntax)
  const sections = text.split('|')
  const blocks: Block[] = []
  for (const [section, piece] of sections.entries()) {
    if (!piece) throw Error('分卷标记的两边都要有页面。')
    text = piece
      .replace(
        /[,、]?(?:然后|再接|接上|接|然后加|加上|和|与|及|后|再)(?=(?:文件|取|提取)?[a-z](?:$|[^a-z]))/gi,
        ';',
      )
      .replace(/[,、](?=(?:文件|取|提取)?[a-z](?:$|[^a-z]))/gi, ';')
    const portions = text.split(/[;+\n]/)
    for (const [i, unit] of portions.entries()) {
      const item = block(unit, inputs)
      if (section && i === 0) item.newPart = true
      blocks.push(item)
    }
  }
  return blocks
}

/** Deterministic subset of everyday requests. Reject unknown tails and
 * ambiguous sources. A failed parse never falls back to a network call. */
export function localRequest(raw: string, inputs: Input[]): Request {
  if (!inputs.length) throw Error('请先选择 PDF。')
  if (!raw.trim() || raw.length > maxExpression)
    throw Error('请填写页码要求，最多 ' + maxExpression + ' 字。')
  if (/\d[ \t]+\d/.test(raw.normalize('NFKC'))) throw Error('多个页码请用逗号分隔。')
  const text = cleaned(raw)
  const ranges = text.match(
    /^([a-z])?的?(?:按)?([\d第页、,-]+)(?:分别保存|分别导出|单独导出|拆成(\d+)份|分为(\d+)份)$/i,
  )
  if (ranges && /[,、]/.test(ranges[2])) {
    const source = choose(inputs, ranges[1])
    const groups = ranges[2].split(/[,、]/)
    const expected = ranges[3] ?? ranges[4]
    if (expected && groups.length !== Number(expected)) throw Error('要求的份数与给出的页码段不一致。')
    return {
      blocks: groups.map((value, i) => ({
        source: source.id,
        pages: range(value, source),
        newPart: i > 0,
      })),
    }
  }
  const separate = text.split(/(?<=1份)[,;、]/)
  if (separate.length > 1 && separate.every((s) => s.endsWith('1份'))) {
    const parts = separate.map((s) => s.replace(/(?:单独|另存为|合为|合成)?1份$/, ''))
    return { blocks: selection(parts.join('|'), inputs) }
  }
  const every = text.match(
    /^(.*?)(?:每隔?|按每|按(?=\d+页1份))(\d*)页(?:拆成|拆开|拆分为?|拆|分成|分为|分隔|切成|切分|分)?(?:1份|1个|一份|一个)?(?:文件)?(?:拆分)?$/,
  )
  const cuts = text.match(
    /^(.*?)(?:从|在|按)第?([\d,、]+)页(?:之|以)?后(?:拆成|切开|分开|拆开|拆分|切分|分割)(?:多份)?$/,
  )
  const single = text.match(/^(.*?)(?:拆成单页|拆分为单页|拆成单页文件|按页拆分|拆为单页)$/)
  if (every || cuts || single) {
    const before = (every || cuts || single)![1].replace(/[,:、]$/, '').replace(/合并后$/, '合并')
    if (!before && inputs.length > 1) throw Error('请先说明要拆分哪个文件，或明确“合并后每 3 页一份”。')
    const blocks = before ? selection(before, inputs) : everything(inputs)
    if (cuts) return { blocks, splitAfter: cuts[2].split(/[,、]/).map(Number) }
    return { blocks, splitEvery: Number(every?.[2] || '1') }
  }
  return { blocks: selection(text, inputs) }
}
export function localPlan(raw: string, inputs: Input[], limit: number) {
  return compilePlan(localRequest(raw, inputs), inputs, limit, limit)
}

export function examples(inputs: Input[]) {
  if (!inputs.length) return []
  const first = inputs[0],
    second = inputs[1]
  const prefix = second ? first.id + ' ' : ''
  const total = inputs.reduce((n, s) => n + s.count, 0)
  const rows: { title: string; text: string }[] = []
  if (second) {
    rows.push({ title: '顺序合并', text: '按当前顺序合并' })
    rows.push({ title: '各取首页', text: '每份文件只取首页，合并为一份' })
    rows.push({
      title: second.id + ' 置前',
      text: [second, ...inputs.filter((s) => s !== second)].map((s) => s.id + ':*').join('; '),
    })
  }
  if (total > 1 && total <= maxParts)
    rows.push({ title: '拆成单页', text: (second ? '合并后' : '') + '每页一份' })
  const size = Math.max(2, Math.ceil(total / maxParts))
  if (total > 2)
    rows.push({
      title: '每 ' + size + ' 页拆分',
      text: (second ? '合并后' : '') + '每 ' + size + ' 页一份',
    })
  if (first.count > 1) {
    rows.push({
      title: prefix + '交换首两页',
      text: first.id + ':' + asRanges([2, 1, ...Array.from({ length: first.count - 2 }, (_, i) => i + 3)]),
    })
    rows.push({ title: prefix + '提取前两页', text: first.id + ':1-2' })
  }
  rows.push({ title: prefix + '首页右转', text: first.id + ' 第 1 页顺时针旋转 90 度' })
  return rows
}
