import type { DataView, RunSummary } from '../contracts'
import { projectBytes } from '../projects'
import { teaching, type Snapshot } from './Summary'
import { codeFor, type ReportKind } from './analysis'
import { describeOptions, isSurvey, itemLimit } from '../survey/model'

const sources: Record<ReportKind, string[][]> = {
  likert: [
    [
      'UCLA OARC · Cronbach α 与维度',
      'https://stats.oarc.ucla.edu/spss/faq/what-does-cronbachs-alpha-mean/',
    ],
    ['psych · 反向计分', 'https://personality-project.org/r/psych/help/reverse.code.html'],
    ['psych · α 与修正项总相关', 'https://personality-project.org/r/psych/help/alpha.html'],
    ['Sijtsma · α 的解释与局限', 'https://doi.org/10.1007/s11336-008-9101-0'],
    ['AJPH · 以 α 估计信度的假设', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4816140/'],
  ],
  crosstab: [
    ['Penn State · Pearson 卡方检验与预期频数', 'https://online.stat.psu.edu/stat200/Lesson11'],
    [
      'SciPy · 独立性检验',
      'https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.chi2_contingency.html',
    ],
    [
      'SciPy · Cramér V',
      'https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.contingency.association.html',
    ],
    ['NIST DLMF · 上不完全 Gamma 函数递推', 'https://dlmf.nist.gov/8.8'],
  ],
  welch: [
    [
      'NIST · 两样本 t 检验与 Welch–Satterthwaite 自由度',
      'https://www.itl.nist.gov/div898/handbook/eda/section3/eda353.htm',
    ],
    [
      'effectsize · 非合并标准差的独立组效应量',
      'https://easystats.github.io/effectsize/reference/cohens_d.html',
    ],
  ],
  paired: [
    ['NIST · 配对观察分析', 'https://www.itl.nist.gov/div898/handbook/prc/section3/prc311.htm'],
    [
      'effectsize · 配对差值标准化方法',
      'https://easystats.github.io/effectsize/reference/repeated_measures_d.html',
    ],
  ],
  regression: [
    ['NIST · 最小二乘', 'https://www.itl.nist.gov/div898/handbook/pmd/section4/pmd431.htm'],
    [
      'NIST · 杠杆值、学生化残差及 Cook 距离',
      'https://itl.nist.gov/div898/software/dataplot/refman1/auxillar/regrdiag.htm',
    ],
    [
      'statsmodels · HC3 标准误',
      'https://www.statsmodels.org/stable/generated/statsmodels.regression.linear_model.OLSResults.HC3_se.html',
    ],
  ],
  clean: [
    ['pandas · 字符串清理', 'https://pandas.pydata.org/docs/reference/api/pandas.Series.str.strip.html'],
    [
      'pandas · 重复行标记',
      'https://pandas.pydata.org/docs/reference/api/pandas.DataFrame.duplicated.html',
    ],
  ],
}
const encoder = new TextEncoder()
export interface Provenance {
  table: string
  script: string
  parameters: string
}
async function hash(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
export async function fingerprint(snapshot: Snapshot): Promise<Provenance> {
  const input = snapshot.input
  const [table, script, parameters] = await Promise.all([
    hash(input.datasets[0].csv),
    hash(input.source),
    hash(JSON.stringify(input.params)),
  ])
  return { table, script, parameters }
}
export function sourceOf(snapshot: Snapshot) {
  const { input, report } = snapshot
  const references = [...sources[report.kind]]
  if (report.kind !== 'clean' && !isSurvey(report.kind))
    references.push(['NIST DLMF · 不完全 Beta 函数', 'https://dlmf.nist.gov/8.17'])
  return {
    title: report.method + ' · ' + input.datasets[0].name.replace(/\.csv$/i, ''),
    template:
      !!report.defaults && input.source === codeFor(report.kind, input.datasets[0].name, report.defaults),
    demo: teaching(snapshot),
    date: new Date(snapshot.at).toLocaleString('zh-CN', { hour12: false }),
    signature: isSurvey(report.kind)
      ? describeOptions(report.kind, report.settings)
      : JSON.stringify(report.settings),
    versions: Object.entries(report.versions)
      .map(([key, value]) => key + ' ' + String(value))
      .join(' · '),
    references,
  }
}
export const concise = (value: unknown) =>
  typeof value === 'number'
    ? value === 0
      ? '0'
      : Math.abs(value) < 0.0001 || Math.abs(value) >= 1e6
        ? value.toExponential(4)
        : String(Number(value.toPrecision(6)))
    : String(value ?? '—')
export function tablesFor(result: RunSummary, kind?: ReportKind) {
  const survey = kind === 'likert' || kind === 'crosstab'
  return result.output
    .filter(
      (item): item is DataView =>
        item.type === 'table' &&
        item.title !== '清洗后预览' &&
        !(survey && ['逐人得分', '排除明细'].includes(item.title)),
    )
    .map((item) => {
      const allItems =
        kind === 'likert' && ['题项诊断', '题项计分分布', '反向计分前的作答分布'].includes(item.title)
      return { ...item, rows: item.rows.slice(0, allItems ? itemLimit : 20) }
    })
}

function clean(text: string) {
  return text.replace(/[\r\n]/g, ' ').replace(/[\\|*~_<>[\]#`]/g, (match) => '\\' + match)
}
export function markdown(snapshot: Snapshot, result: RunSummary, audit: Provenance) {
  const { report: r } = snapshot
  const meta = sourceOf(snapshot)
  const parts = [
    '# ' + clean(meta.title),
    meta.demo ? '合成课堂示例，不能当作真实研究发现。' : '',
    '使用本机表格 ' + clean(snapshot.input.datasets[0].name) + ' · ' + meta.date,
    '## 方法与样本',
    clean(r.direction) +
      '。共 ' +
      r.total +
      ' 行，纳入 ' +
      r.used +
      ' 行，排除 ' +
      (r.total - r.used) +
      ' 行。',
    ...r.excluded.map((text) => '- ' + clean(text)),
    ...r.assumptions.map(clean),
    '## 主要结果',
    ...r.findings.map(clean),
  ]
  for (const table of tablesFor(result, r.kind)) {
    const row = (values: unknown[]) =>
      '| ' + values.map((value) => clean(concise(value))).join(' | ') + ' |'
    parts.push(
      '### ' + clean(table.title),
      [row(table.columns), row(table.columns.map(() => '---')), ...table.rows.map(row)].join('\n'),
    )
    if (table.total > table.rows.length)
      parts.push('仅列前 ' + table.rows.length + ' 行。完整记录可在分析项目查看。')
  }
  parts.push(
    '## 读图与局限',
    clean(r.chartNote),
    ...r.limitations.map(clean),
    '## 复现信息',
    clean(meta.versions),
    meta.template ? '由灵元分析模板运行。' : '脚本已自定义，请复核方法。',
    clean(meta.signature),
    '规范化主表 SHA-256 ' + audit.table,
    '脚本 SHA-256 ' + audit.script,
    '参数 SHA-256 ' + audit.parameters,
    '## 方法资料',
    ...meta.references.map(([name, url]) => '- ' + name + ' ' + url),
  )
  return parts.filter(Boolean).join('\n\n')
}

export function htmlBytes(element: HTMLElement) {
  const doc = document.implementation.createHTMLDocument('灵元分析报告')
  doc.documentElement.lang = 'zh-CN'
  const charset = doc.createElement('meta')
  charset.setAttribute('charset', 'utf-8')
  const policy = doc.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
  const viewport = doc.createElement('meta')
  viewport.name = 'viewport'
  viewport.content = 'width=device-width, initial-scale=1'
  const style = doc.createElement('style')
  style.textContent =
    'body{max-width:850px;padding:30px 6%;margin:auto;color:#202638;background:white;font:15px/1.85 Arial,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}h2{font-size:22px}h3{margin-top:28px;color:#4a45ab}p{margin:8px 0}small{color:#616880}svg{display:block;margin:14px auto;max-width:100%;height:auto}article,table{break-inside:avoid}article{margin:14px 0}.lyp-grid{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}td,th{text-align:left;padding:6px 9px;border:1px solid #d8dcec}th{background:#f0f2fa}code{display:block;margin:6px 0;font-size:12px;white-space:pre-wrap}li{margin:4px 0}'
  doc.head.prepend(charset, policy, viewport, style)
  const copy = element.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[data-chart-guide]').forEach((item) => item.remove())
  doc.body.append(copy)
  return encoder.encode('<!doctype html>\n' + doc.documentElement.outerHTML)
}

export async function archive(snapshot: Snapshot, result: RunSummary, audit: Provenance, html: Uint8Array) {
  const { zipSync } = await import('fflate')
  const { input, project } = snapshot
  const meta = sourceOf(snapshot)
  const readme = [
    '灵元 · 数据分析复现包',
    '本包含数据、参数和脚本明文。请勿将含隐私或敏感信息的包上传到公开位置。',
    '',
    '应用内复跑',
    '在灵元 Python 工作室选择本机脚本 → 导入脚本，打开 project.lypy.json，核对脚本及数据后点击运行。',
    '图表和报告使用运行时的规范化表格。Excel 原始文件中的布局、公式、宏和批注不在包中。',
    '',
    '独立复核',
    '推荐使用与记录一致的环境 ' + meta.versions + '。脚本读取 data/input.csv.txt 和 parameters.json。',
    '检查 analysis.py 后在新目录中运行 python analysis.py。外部运行会在 output 目录写入数值结果，工作室内可重绘图形。',
    meta.template ? '使用内置科研分析模板。' : '当前为自定义脚本，外部环境可能需要额外依赖。',
    '报告见 report.html，纯文本摘要见 report.md，完整数值记录见 analysis.json。',
    'manifest.json 的主表指纹针对规范化后的 UTF-8 CSV 内容，非 Excel 或上传原始文件字节。',
  ].join('\n')
  const files: Record<string, Uint8Array> = {
    'README.txt': encoder.encode(readme),
    'report.html': html,
    'report.md': encoder.encode(markdown(snapshot, result, audit)),
    'project.lypy.json': projectBytes(project),
    'data/input.csv.txt': encoder.encode(input.datasets[0].csv),
    'analysis.py': encoder.encode(input.source),
    'parameters.json': encoder.encode(JSON.stringify(input.params)),
    'analysis.json': encoder.encode(JSON.stringify(snapshot.report, null, 2)),
    'manifest.json': encoder.encode(
      JSON.stringify(
        { sha256: audit, at: new Date(snapshot.at).toISOString(), versions: snapshot.report.versions },
        null,
        2,
      ),
    ),
  }
  const outputs = result.files.filter((item) => item.name.endsWith('.csv'))
  if (isSurvey(snapshot.report.kind)) {
    const index = result.output.filter((item): item is DataView => item.type === 'table' && !!item.file)
    files['tables/README.txt'] = encoder.encode(
      [
        '问卷结果表 · 按 UTF-8 CSV 文本保存。请先核对再导入表格。',
        '复现包包含分析输入和逐行记录。逐人得分与排除明细不会进入模板生成的图文报告或文稿。',
        ...index.map((table) => table.file + '.txt　' + table.title + '　' + table.total + ' 行'),
      ].join('\n'),
    )
  }
  for (const file of outputs) files['tables/' + file.name + '.txt'] = file.bytes
  return zipSync(files, { level: 3 })
}
