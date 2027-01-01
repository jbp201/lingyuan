import type {
  OfficeInspection,
  OfficeIssue,
  OfficeLocator,
  OfficeMetric,
  OfficeReport,
  OfficeVersion,
} from './contract'
import { address } from '../../studio/sheets/delimited'

export interface Place {
  address: string
  locator?: OfficeLocator
}

// Only diagnostics from this fixed vocabulary can be persisted or sent to the
// model. Existing editor hints and parser exceptions may contain user data.
const errors = {
  export: '本机导出未完成，请回到作品解决导出问题后重试。',
  package: '导出包缺少必要部件或结构无效，无法完成回读。',
  limit: '作品超出本机核查容量，未能完整核对。',
  count: '导出文件中的页、工作表或分节数量与预期不符。',
  relationship: '文件内部引用缺少对应部件。',
  missing: '应输出的字段未完整写入文件。',
  pageNumbers: '页脚没有找到预期的页码域，请核实分节和页脚设置。',
  contents: '没有找到预期的目录域，请核实目录设置。',
  changed: '回读内容与作品中的可比内容不一致。',
  mediaChanged: '导出的图片数据和该页原图不同，请打开页面核对。',
  empty: '导出结果没有可核对的正文或数据。',
  grid: '原生表格的单元格、行列数量或尺寸与预期不符。',
  geometry: '图表或表格的位置与本机预览不符。',
  chart: '图表缓存、坐标范围或内嵌工作簿与本页数据不一致。',
  scores: '单元格的类型或值与本机结果不一致。',
  formula: '公式未以可复算的原生公式写入，或引用发生了变化。',
  cache: '公式缓存缺失或与本机计算结果不符。',
  fault: '出现错误单元格，请在表格中核对引用与计算。',
  cycle: '公式存在循环引用，请核对明细和合计的起止行。',
  ref: '公式引用的工作表或区域无效，请核对引用位置。',
  cycleText: '循环引用，公式已按文字导出。',
  refText: '引用超出有效范围，公式已按文字导出。',
  divideText: '计算出现 #DIV/0!，公式已按文字导出。请核对分母或样本量。',
  outside: '导出的对象超出实际页面范围。',
  editor: '本机编辑器检测到阻止正常交付的问题。',
}
const warnings = {
  placeholder: '发现疑似待填写的占位文字。',
  outline: '请核对标题层级或分节设置。',
  repeated: '发现重复段落，请核对是否有意保留。',
  punctuation: '正文有连续标点，请核对。',
  code: '代码块可能没有闭合。',
  citation: '参考文献存在缺项、未关联或需要复核的记录。',
  footnote: '脚注定义与引用未完全配对，请检查重复或未使用的脚注。',
  date: '日期未被识别为完整的年月日，按文字保留。',
  percentUnit: '百分比列中有按原数保留的数值，请核实应使用小数还是百分号。',
  markup: '公式、脚注或标记未完全转换，请核对源文。',
  picture: '图片没有嵌入导出文件，请核对插图位置。',
  unusedPicture: '本页仍保存配图，但当前版式没有展示。若要显示，请选择图文或封面版式。',
  omittedSource: '当前版式没有完整显示来源栏，请核对本页。',
  overlap: '文字框与图表或表格区域相交，请查看实际显示。',
  clipped: '本机预览存在截断或显示不全的风险。',
  small: '本机排版字号偏小，请检查投影可读性。',
  packed: '内容或图例较密，请检查实际放映效果。',
  fallback: '数据未转换为预期的原生对象，请核对格式。',
  textTable: '此页有表头和数据，但导出后仍是文字。可在「自动排版」中勾选「自动推荐版式」恢复表格。',
  unclearTable: '此页疑似表格的内容仍是文字。请单独安排表格页，检查标题行、分隔行和列数。',
  notation: '发现保留为文字的疑似公式或未转换标记。',
  source: '本机源表规则提示需要人工复核。',
  blankRef: '直接运算引用了空白单元格，请核对是否应按零处理。',
  spareRows: '公式范围包含尚未填写的预留行，请核对范围。',
  typedNumber: '数字样式的值按文本保留，汇总时可能被忽略。',
  missingFormula: '相邻明细按同一规则计算，本行有数值输入但结果格为空，请确认是否有意留空。',
  fixedResult: '相邻明细按同一规则计算，本格为固定数值，请确认是否有意覆盖。',
  sumEdge: '末行合计范围外还有一条相邻数值明细，请确认是否应计入。',
  style: '数字格式与源表不一致，请核对日期或百分号。',
  highRow: '实际导出行高已达到上限，请检查内容是否可见。',
  freeze: '表头未按预期冻结。',
  page: '本机排版检查提示需要复核本页。',
}
type Diagnosis = keyof typeof errors | keyof typeof warnings
const messages = { ...errors, ...warnings }
const formats = { document: 'DOCX', sheet: 'XLSX', slides: 'PPTX' }
const limits = {
  document: '核对默认导出结构和可比内容，未在 Word 中分页。目录与页码域可能需要更新。',
  slides: '结合导出文件和本机预览核对。实际放映的字体、换行和遮挡仍需目视复核。',
  sheet: '对照本机计算与导出文件，未启动 Excel 重算。不能据此确认业务口径或计算方法正确。',
}
export class Findings {
  bytes = 0
  private metrics: OfficeMetric[] = []
  private severe: OfficeIssue[] = []
  private advice: OfficeIssue[] = []
  private errors = 0
  private warnings = 0
  private incomplete = false
  constructor(readonly version: OfficeVersion) {}
  omitted(errors: number, warnings: number) {
    this.errors += Math.max(0, errors)
    this.warnings += Math.max(0, warnings)
  }
  count(label: string, value: number, unit?: string) {
    if (Number.isSafeInteger(value) && value >= 0) this.metrics.push({ label, value, unit })
  }
  flag(code: Diagnosis, place?: Place) {
    if (code === 'limit' || code === 'export' || code === 'package') this.incomplete = true
    const severe = Object.hasOwn(errors, code)
    if (severe) this.errors++
    else this.warnings++
    const list = severe ? this.severe : this.advice
    if (list.length < 12)
      list.push({ severity: severe ? 'error' : 'warning', message: messages[code], ...place })
  }
  finish(): OfficeInspection {
    const { version, metrics, errors, warnings, bytes } = this
    const { kind } = version
    const issues = this.severe.concat(this.advice).slice(0, 12)
    const note = !bytes
      ? '没有可供回读的导出文件，未验证交付结果。'
      : this.incomplete
        ? '文件未完整回读，不能确认交付结果。'
        : limits[kind]
    const report: OfficeReport = {
      schema: 1,
      version,
      kind,
      status: errors ? 'blocked' : warnings ? 'attention' : 'checked',
      bytes,
      metrics,
      errors,
      warnings,
      issues,
      note,
    }
    const list = issues.slice(0, 6)
    const text = [
      formats[kind] +
        ' 本机核查。' +
        (bytes ? '实际导出 ' + bytes + ' 字节。' : '导出未完成。') +
        (errors || warnings
          ? '错误 ' + errors + ' 项，提醒 ' + warnings + ' 项。'
          : '检查范围内未发现异常。'),
      metrics.map((m) => m.label + ' ' + m.value + (m.unit ?? '')).join('，'),
      ...list.map((i) =>
        [i.severity === 'error' ? '错误' : '提醒', i.address, i.message].filter(Boolean).join(' · '),
      ),
      list.length < errors + warnings ? '仅列前 ' + list.length + ' 项。' : '',
      note,
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 1200)
    return { text, report }
  }
}

/** Page, sheet and row numbers are one based, matching Studio. */
export const slideAt = (n: number): Place => ({ address: '第 ' + n + ' 页', locator: { slide: n } })
export function cellAt(sheet: number, row: number, column: number): Place {
  return {
    address: '第 ' + (sheet + 1) + ' 表 · ' + address(row, column),
    locator: { sheet: sheet + 1, row: row + 1, column: column + 1 },
  }
}
export function linesOf(text: string) {
  const lines = text.split('\n')
  const offsets: number[] = []
  let at = 0
  for (const line of lines) {
    offsets.push(at)
    at += line.length + 1
  }
  function lineAt(index: number): Place {
    const n = Math.max(1, Math.min(lines.length, index))
    return {
      address: '正文第 ' + n + ' 行',
      locator: { offset: offsets[n - 1], length: lines[n - 1].length },
    }
  }
  function offsetAt(start: number, length: number): Place {
    const offset = Math.max(0, Math.min(text.length, start))
    let low = 0,
      high = offsets.length - 1
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (offsets[mid] > offset) high = mid - 1
      else low = mid
    }
    return {
      address: '正文第 ' + (low + 1) + ' 行',
      locator: { offset, length: Math.max(0, Math.min(text.length - offset, length)) },
    }
  }
  return { lineAt, offsetAt }
}
