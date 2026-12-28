import type { ToolArgs, ToolContext } from '../../engine'
import type { RunInput } from '../contracts'
import { codeFor, methods } from '../research/analysis'
import type { AnalysisMethod, AnalysisTable } from './contracts'
import summary from './summary.py?raw'

export interface Plan {
  call: string
  run: string
  round: number
  args: string
  method: AnalysisMethod
  title: string
  localName?: string
  detail: string
  fields: string[]
  source: string
  params: RunInput['params']
  table: AnalysisTable
}

export const tableName = '本机所选数据.csv'
const inferenceShare =
  '返回输入与纳入数、估计值、置信区间、双侧 p 和标准误。有效样本不足 5 个时仅返回数量。'
const shareLimits: Record<AnalysisMethod, string> = {
  summary:
    '逐列返回列号、空白数、有效数值个数。仅在该列至少有 5 个有效数值时返回均值、中位数和样本标准差。',
  paired: inferenceShare + ' 样本足够时另含配对效应量 dz 和差值标准差。',
  regression: inferenceShare + ' 样本足够时另含斜率、截距、R²、调整 R²、残差标准差和 HC3 标准误。',
  welch:
    '返回总行数、两组样本量、均值差、区间、标准误、双侧 p 和效应量，不返回实际组名。任一组少于 5 个时仅返回数量。',
  clean: '仅返回行数、调整的空白和缺失标记数量、排除的空行和重复行数量。',
}
const uses: Record<AnalysisMethod, string[]> = {
  summary: ['y'],
  paired: ['x', 'y', 'id', 'confidence'],
  welch: ['group', 'y', 'id', 'first', 'second', 'confidence'],
  regression: ['x', 'y', 'id', 'confidence'],
  clean: ['trim', 'markers', 'dropBlank', 'dropDuplicates'],
}
function requestFor(method: AnalysisMethod, args: ToolArgs, table: AnalysisTable) {
  const read = (key: string, required = true) => {
    if (!required && !args[key]) return ''
    const value = String(args[key] ?? '')
    if (!table.columns.includes(value)) throw new Error('参数 ' + key + ' 需要本轮已选的确切列名。')
    return value
  }
  const fields = table.columns
  const settings: RunInput['params'] = {}
  if (method === 'summary') {
    settings.y = read('y', false)
    return {
      settings,
      fields,
      action:
        '按列统计空白与有效数值。均值、中位数和样本标准差只使用有限数值。直方图选取' +
        (settings.y ? '「' + settings.y + '」' : '首个数值列') +
        '。',
    }
  }
  if (method === 'clean') {
    settings.trim = args.trim !== false
    settings.markers = String(args.markers ?? '').replace(/[，、；;]/g, ',')
    settings.dropBlank = args.dropBlank !== false
    settings.dropDuplicates = args.dropDuplicates === true
    return {
      settings,
      fields,
      action: [
        '在本机副本上清洗，不改动原表。',
        settings.trim ? '去除首尾空白。' : '保留首尾空白。',
        settings.markers ? '以下标记转为空白：' + JSON.stringify(settings.markers) : '不替换缺失标记。',
        settings.dropBlank ? '排除全空行。' : '保留全空行。',
        settings.dropDuplicates
          ? '按所有已选列去重，仅保留第一条。不同对象也可能有相同记录，请核对。'
          : '保留重复行。',
      ].join(''),
    }
  }
  const a = method === 'welch' ? read('group') : read('x')
  const y = read('y'),
    id = read('id', false)
  const selected = [a, y, id].filter(Boolean)
  if (new Set(selected).size !== selected.length) throw new Error('分析变量与对象编号需选用不同的列。')
  settings.id = id
  settings.confidence = Number(args.confidence ?? 95)
  settings.y = y
  let action: string
  if (method === 'welch') {
    const first = String(args.first ?? '').trim(),
      second = String(args.second ?? '').trim()
    if (!!first !== !!second || (!!first && first === second))
      throw new Error('需要两个不同组名，或同时留空。')
    Object.assign(settings, { group: a, first, second })
    action =
      '比较「' +
      y +
      '」，「' +
      a +
      '」为分组列。确认两组为独立样本。' +
      (first
        ? '组别方向为 ' + JSON.stringify(first) + ' 减 ' + JSON.stringify(second) + '。'
        : '批准后在本机读取该列首次出现的两个非空组名，填入 first、second。必须正好两组，按第一组减第二组。')
  } else {
    settings.x = a
    action =
      method === 'paired'
        ? '每行须对应同一对象。计算「' + y + '」减「' + a + '」，仅纳入完整配对。'
        : '以「' + a + '」解释「' + y + '」，拟合含截距的一元线性回归，请核对独立性、线性与残差。'
  }
  action +=
    ' 置信水平 ' +
    settings.confidence +
    '%。' +
    (id ? '按「' + id + '」核对编号。' : '未指定对象编号，请确认观察独立性。')
  return { settings, fields: selected, action }
}

export function prepare(args: ToolArgs, table: AnalysisTable, key: string, ctx: ToolContext): Plan {
  const method = String(args.method) as AnalysisMethod
  if (!Object.hasOwn(uses, method)) throw new Error('请使用支持的本机统计方法。')
  if (Object.keys(args).some((name) => !['table', 'method', ...uses[method]].includes(name)))
    throw new Error('所选方法包含不适用的参数，请只填写该方法所需的参数。')
  const { settings: params, fields, action } = requestFor(method, args, table)
  const source = method === 'summary' ? summary : codeFor(method, tableName, params)
  const title = '本机分析 · ' + (method === 'summary' ? '描述统计' : methods[method].name) + ' · ' + key
  const detail = [
    (table.example ? '合成课堂示例 · ' : '') + table.rows + ' 行 × ' + fields.length + ' 列',
    '送入沙盒的列 ' + JSON.stringify(fields),
    action,
    '',
    table.shareSummary
      ? '允许将汇总交给当前模型。' + shareLimits[method]
      : '仅在本机查看。模型只会知道分析成功或失败，不会收到统计数字。',
    '不回传原始行、图表、逐行诊断、文件内容或错误堆栈。后续模型解读按所选方案计费。',
    '离线 Python 最多运行 45 秒。将把本次输入列、参数、代码和结果作为可复跑项目加密保存在当前账号。',
    '',
    '运行参数 ' + JSON.stringify(params),
    '以下是本机内置脚本',
    source,
  ].join('\n')
  return {
    title,
    detail,
    source,
    fields,
    method,
    params,
    table,
    call: ctx.callId,
    run: ctx.runId,
    round: ctx.round,
    args: JSON.stringify(args),
  }
}
