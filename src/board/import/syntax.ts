import type { Arrow, Shape } from '../contracts'

export const limits = {
  source: 48_000,
  lines: 1_200,
  nodes: 120,
  edges: 220,
  groups: 24,
  id: 80,
  node: 120,
  edge: 80,
  group: 64,
}
export const directions = { TD: '从上到下', LR: '从左到右', BT: '从下到上', RL: '从右到左' } as const
export type Direction = keyof typeof directions
export type Vertex = { id: string; label: string; shape: Shape; group?: string; line: number }
export type Arc = { from: string; to: string; arrow: Arrow; dashed: boolean; label: string; line: number }
export type Group = { id: string; label: string; line: number }
export type Flow = { direction: Direction; nodes: Vertex[]; edges: Arc[]; groups: Group[] }

export class FlowError extends Error {
  constructor(
    message: string,
    readonly line = 1,
    readonly column = 1,
  ) {
    super(message)
    this.name = 'FlowError'
  }
}

const definition = /^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/u
const directives =
  /^(?:style|class|classDef|linkStyle|click|href|callback|call|link|direction|accTitle|accDescr|title|subgraph|graph|flowchart|init|config|theme|end)$/i
const control =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff\ufffe\uffff\p{Cs}]/u
const active =
  /(?:\b(?:javascript|vbscript|file|data|content|blob|https?|ftp|mailto|tel|sms|intent|ssh|smb)\s*:|(?:^|[\s(])\/\/\S|\bwww\.|\b(?:href|src|on[a-z]+|style)\s*=|url\s*\(|!\[|\]\s*\(|\bfa[brs]?:fa-|:::\S|@\s*\{|\x60|\$\$|%%\s*\{)/iu
const markup = /<(?:\/?[a-z][\w:.-]*(?:\s[^<>]*)?\/?>|[!?])|(?:&(?:#?\w+)|#[0-9]{2,7});/iu
const shapePairs: readonly [string, string, Shape][] = [
  ['([', '])', 'pill'],
  ['((', '))', 'ellipse'],
  ['[(', ')]', 'database'],
  ['[', ']', 'card'],
  ['(', ')', 'pill'],
  ['{', '}', 'diamond'],
]
type Link = Pick<Arc, 'arrow' | 'dashed' | 'label'>
const connections: readonly [string, Arrow, boolean][] = [
  ['<-->', 'both', false],
  ['-.->', 'end', true],
  ['-.-', 'none', true],
  ['-->', 'end', false],
  ['---', 'none', false],
]

/** Each non-comment line is consumed entirely. Unsupported suffixes are
 * errors even when the preceding statement already formed a valid graph. */
class Line {
  at = 0
  constructor(
    readonly raw: string,
    readonly number: number,
  ) {}
  get rest() {
    return this.raw.slice(this.at)
  }
  get column() {
    return this.at + 1
  }
  get end() {
    return this.at >= this.raw.length || this.raw[this.at] === ';'
  }
  error(reason: string, at = this.at): never {
    throw new FlowError(reason, this.number, at + 1)
  }
  space() {
    while (this.raw[this.at] === ' ' || this.raw[this.at] === '\t') this.at++
  }
  take(token: string) {
    if (!this.raw.startsWith(token, this.at)) return false
    this.at += token.length
    return true
  }
  word() {
    const id = definition.exec(this.rest)?.[0]
    if (!id) this.error('需要节点编号。编号仅用中英文、数字、下划线或字词之间的短横线。')
    if (id.length > limits.id) this.error('节点和分组编号最多 80 个字符。')
    if (id === 'end' || (id.toLowerCase() !== 'end' && directives.test(id)))
      this.error(
        id === 'end'
          ? 'end 用于结束分组。请换一个节点编号，显示文字可写在方括号中。'
          : '不支持指令或保留字「' + id + '」。请移除样式、交互和配置，或换一个节点编号。',
      )
    this.at += id.length
    return id
  }
  text(raw: string, max: number, name: string, start: number) {
    const value = raw
      .trim()
      .replace(/<br\s*\/?>/gi, '\n')
      .trim()
    if (!value.trim()) this.error(name + '不能为空。', start)
    if (value.length > max) this.error(name + '最多 ' + max + ' 个字符。请缩短后再试。', start)
    if (active.test(value) || markup.test(value) || control.test(value))
      this.error(name + '只接受普通文字。请移除链接、脚本、图标、标记或实体编码。', start)
    return value
  }
  quoted() {
    const pos = this.at
    this.at++
    const end = this.raw.indexOf('"', this.at)
    if (end === -1 || this.raw[end - 1] === '\\')
      this.error('双引号未闭合，或包含不支持的转义。请用中文引号表示正文引语。', pos)
    const raw = this.raw.slice(this.at, end)
    this.at = end + 1
    this.space()
    return raw
  }
  delimited(close: string, max: number, name: string) {
    this.space()
    const start = this.at
    let value: string
    if (this.raw[this.at] === '"') {
      value = this.quoted()
      if (!this.take(close)) this.error('双引号后的' + name + '应以 ' + close + ' 结束。')
    } else {
      const end = this.raw.indexOf(close, this.at)
      if (end < 0) this.error(name + '缺少结束符 ' + close + '。跨行请使用 <br/>。')
      value = this.raw.slice(this.at, end)
      if (/["\[\]{}]/u.test(value) || /\s(?:-->|-\.->|---|<-->)\s/u.test(value))
        this.error(name + '含有保留符号。请检查括号，或将这段文字用双引号包住。', start)
      this.at = end + close.length
    }
    return this.text(value, max, name, start)
  }
  shape() {
    const at = this.at
    if (/^(?:\[\[|\{\{|\(\(\(|\[[/\\]|>|\(\s*["']?\x60)/u.test(this.rest))
      this.error('不支持此节点外形或富文本。请改用矩形、判断框、胶囊、椭圆或数据库。')
    for (const [open, close, shape] of shapePairs) {
      if (!this.take(open)) continue
      const label = this.delimited(close, limits.node, '节点文字')
      if (open === '[' && /[/\\]$/.test(label) && this.raw[at + 1] !== '"')
        this.error('不支持斜边框。若斜线是文字的一部分，请用双引号包住标签。', at)
      return { shape, label, syntax: open }
    }
  }
  edge(): Link {
    const pos = this.at
    for (const [symbol, arrow, dashed] of connections) {
      if (!this.take(symbol)) continue
      if ((arrow === 'none' && /^[ox]/.test(this.rest)) || /^[-=<>]/.test(this.rest))
        this.error('请使用普通箭头或无箭头连线，不支持特殊端点和加长符号。', pos)
      this.space()
      const label = this.take('|') ? this.delimited('|', limits.edge, '连线文字') : ''
      return { arrow, dashed, label }
    }
    const dotted = this.take('-.')
    if (!dotted && !this.take('--')) {
      if (/^(?:::|@|%%)/.test(this.rest)) this.error('请移除样式、配置与附加指令。普通注释须独立成行。')
      if (/^(?:==|~~|<--)/.test(this.rest))
        this.error('不支持粗线、隐藏线或反写箭头。请调整起点和终点后改用 -->。')
      this.error('此处需要连线或分号。每条独立语句请换行或用分号分隔。')
    }
    this.space()
    const labelStart = this.at
    let raw: string
    if (this.raw[this.at] === '"') raw = this.quoted()
    else {
      const end = this.rest.search(dotted ? /\.->?/ : /--[>-]/)
      if (end < 0) this.error(dotted ? '虚线缺少 .-> 或 .-。' : '带文字的连线缺少 --> 或 ---。', pos)
      raw = this.rest.slice(0, end)
      if (/[;|\[\]{}"]|:::|%%/u.test(raw)) this.error('连线标注有保留符号，请改用 -->|标注|。', pos)
      this.at += end
    }
    const label = this.text(raw, limits.edge, '连线文字', labelStart)
    const arrow = this.take(dotted ? '.->' : '-->')
      ? 'end'
      : this.take(dotted ? '.-' : '---')
        ? 'none'
        : undefined
    if (!arrow) this.error('连线标注后缺少合法的箭头。')
    return { arrow, dashed: dotted, label }
  }
}

export function readFlow(source: string): Flow {
  if (source.length > limits.source) throw new FlowError('代码超过 48,000 个字符，请先拆成较小的流程图。')
  const lines = source
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  if (lines.length > limits.lines) throw new FlowError('最多 1,200 行，请按流程拆分。', limits.lines + 1)
  const vertices = new Map<string, Vertex>()
  const definitions = new Map<string, { line: number; syntax: string }>()
  const groups: Group[] = []
  const groupNames = new Set<string>()
  const members = new Set<string>()
  let group: Group | undefined
  let direction: Direction | undefined
  const links = new Map<string, Arc>()
  const edges: Arc[] = []
  function node(line: Line) {
    const pos = line.at
    const id = line.word()
    if (groupNames.has(id)) line.error('白板连线需连接具体节点，不能连接整个分组「' + id + '」。', pos)
    line.space()
    const shape = line.shape()
    const known = vertices.get(id)
    if (known && group && known.group !== group.id)
      line.error('节点「' + id + '」已在分组外出现。请先定义各分组，再在 end 后写跨组连线。', pos)
    const row: Vertex = known || { id, line: line.number, shape: 'card', label: id, group: group?.id }
    if (shape) {
      const first = definitions.get(id)
      if (first && (first.syntax !== shape.syntax || row.label !== shape.label))
        line.error('节点「' + id + '」与第 ' + first.line + ' 行的定义不同。请保留一个形状和名称。', pos)
      if (!first) {
        row.label = shape.label
        row.shape = shape.shape
        row.line = line.number
        definitions.set(id, { line: line.number, syntax: shape.syntax })
      }
    }
    if (!known) {
      if (vertices.size >= limits.nodes) line.error('最多转换 120 个节点，请拆分流程图。', pos)
      vertices.set(id, row)
    }
    if (group) members.add(group.id)
    line.space()
    return id
  }
  function batch(line: Line) {
    const keys: string[] = []
    do {
      line.space()
      if (line.end) line.error('缺少连线终点或并列节点。请把起点、连线和终点写在同一行。')
      const key = node(line)
      if (keys.includes(key)) line.error('同一组并列节点中编号「' + key + '」重复。')
      keys.push(key)
    } while (line.take('&'))
    return keys
  }
  function beginGroup(line: Line) {
    if (group) line.error('仅支持一层分组，请移除嵌套的 subgraph。')
    if (groups.length >= limits.groups) line.error('最多转换 24 个分组。')
    line.at += 'subgraph'.length
    line.space()
    const start = line.at
    const tail = line.rest
    const explicit = /^[\p{L}\p{N}_-]+[ \t]*\[/u.test(tail)
    let alias: string | undefined
    let label: string
    if (explicit) {
      alias = line.word()
      line.space()
      if (!line.take('[')) line.error('请使用 subgraph 编号[分组名]。')
      label = line.delimited(']', limits.group, '分组名称')
    } else {
      if (tail.startsWith('"')) label = line.text(line.quoted(), limits.group, '分组名称', start)
      else {
        const raw = tail.split(';', 1)[0]
        if (/["\[\]{}]|--|-\.|==|%%|[:@]/.test(raw))
          line.error('请使用文本分组名称，或 subgraph 编号[分组名]。', start)
        label = line.text(raw, limits.group, '分组名称', start)
        line.at += raw.length
      }
      alias = label
    }
    if (groupNames.has(alias) || vertices.has(alias))
      line.error('分组编号或名称「' + alias + '」与已有定义冲突。', start)
    groupNames.add(alias)
    const id = explicit ? alias : '__group_' + (groups.length + 1)
    if (groups.some((g) => g.id === id)) line.error('分组编号与系统分组重复，请换一个编号。', start)
    group = { id, label, line: line.number }
    groups.push(group)
  }
  for (const [index, raw] of lines.entries()) {
    const line: Line = new Line(raw, index + 1)
    const bad = raw.search(control)
    if (bad >= 0) line.error('含有无法安全保留的控制字符。', bad)
    line.space()
    if (line.rest.startsWith('%%')) {
      if (/^%%\s*\{/.test(line.rest)) line.error('不支持 Mermaid 配置指令，请移除后再转换。')
      continue
    }
    while (line.at < raw.length) {
      if (line.take(';')) {
        line.space()
        continue
      }
      const initial = line.at
      if (direction === undefined) {
        const head = /^(?:flowchart|graph)[ \t]+(TD|TB|LR|RL|BT)(?=\s|;|$)/i.exec(line.rest)
        if (!head) line.error('仅支持以 flowchart 或 graph 开头的流程图。方向请写 TD、TB、LR、RL 或 BT。')
        direction = (head[1].toUpperCase() === 'TB' ? 'TD' : head[1].toUpperCase()) as Direction
        line.at += head[0].length
      } else if (/^subgraph(?=\s|;|$)/i.test(line.rest)) beginGroup(line)
      else if (/^end(?=\s|;|$)/.test(line.rest)) {
        if (!group) line.error('没有可以结束的分组。end 是分组结束语。')
        if (!members.has(group!.id)) line.error('分组内没有节点。')
        group = undefined
        line.at += 3
      } else {
        let left = batch(line)
        while (!line.end) {
          const pos = line.at
          const link = line.edge()
          const right = batch(line)
          for (const from of left)
            for (const to of right) {
              if (from === to) line.error('白板不支持同一节点连回自己，请增加一个中间步骤。', pos)
              if (edges.length >= limits.edges) line.error('最多转换 220 条连线。并列关系会逐条展开。', pos)
              const key = from + '>' + to
              const reverse = links.get(to + '>' + from)
              if (links.has(key) || (reverse && (reverse.arrow !== 'end' || link.arrow !== 'end')))
                line.error('同一对节点存在重复或重叠连线。请使用独立中间节点区分分支。', pos)
              const edge = { from, to, ...link, line: line.number }
              links.set(key, edge)
              edges.push(edge)
            }
          left = right
        }
      }
      line.space()
      if (!line.end || line.at === initial) line.error('多余的内容。图头、分组和节点间请换行或用分号分隔。')
    }
  }
  if (group) throw new FlowError('分组「' + group.label + '」缺少独立的 end。', group.line)
  if (!direction) throw new FlowError('请提供 flowchart 或 graph 流程图。')
  if (!vertices.size) throw new FlowError('没有可转换的节点，请填写完整流程图。', lines.length)
  return { direction, nodes: [...vertices.values()], edges, groups }
}
