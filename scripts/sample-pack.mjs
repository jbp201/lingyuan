import { readFile, writeFile } from 'node:fs/promises'
import { createHash, createPublicKey, sign, verify } from 'node:crypto'
import { isAbsolute, relative, resolve } from 'node:path'
import { zipSync, strToU8 } from 'fflate'

const metadata = [
  [
    'sample-paper.docx',
    '论文稿',
    '课堂任务完成时长的描述统计',
    '用两张表、六个公式和一条脚注练习论文排版。',
  ],
  ['paper-review.docx', '返修', '导师批注与逐条返修', '核对三条模拟批注，查看回复并试着整理修订意见。'],
  [
    'review-matrix.xlsx',
    '数据表',
    '课堂观察综述核对表',
    '修改样例时长或人数，在四张工作表里核对八项结果。',
  ],
  ['thesis-defense.pptx', '答辩', '课堂反馈与学习参与', '用折线图和原始人数复核四周参与率，练习八页答辩。'],
  ['math-slides.pptx', '公式', '描述统计公式演练', '讲解列向量、均值和样本标准差，含六个可编辑公式。'],
  [
    'business-report.pptx',
    '汇报',
    '交付表现与下半年计划',
    '比较目标与实际，练习用柱状图和正负条形图说明差额。',
  ],
  [
    'latex-project.zip',
    '源文件',
    '中文论文 LaTeX 源项目',
    '同一篇统计练习的 XeLaTeX 源码、Markdown 文稿与编译说明。',
  ],
  [
    'service-month.xlsx',
    '单位月报',
    '服务站明细与汇总结果',
    '三家服务站、18 条记录和跨年报表。需要可刷新配置时请在客户端创建月报练习项目。',
  ],
  [
    'service-brief.docx',
    '业务简报',
    '服务站月度业务简报',
    '核对三个月合计与单月实绩，查看差额说明和交付事项。',
  ],
  [
    'service-review.pptx',
    '演示汇报',
    '三分钟服务站月报',
    '在五页演示中核对数量与完成率。内含两张可编辑图表和逐页讲稿。',
  ],
]
const dir = resolve('site/samples')
const keyPath = process.env.LINGYUAN_MARKET_SIGNING_KEY
if (!keyPath || !isAbsolute(keyPath) || !relative(process.cwd(), keyPath).startsWith('..'))
  throw new Error('Specify an external signing key.')
const key = await readFile(keyPath)
const pub = createPublicKey(key)
if (
  pub.export({ type: 'spki', format: 'der' }).toString('base64') !==
  JSON.parse(await readFile('src/catalog/signers.json', 'utf8')).v1
)
  throw new Error('Signing identity does not match this build')
const revision = Number(process.argv[2])
if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('Provide the new catalog revision.')
const items = []
const parts = {}
const lines = [
  '灵元工作台 · 练习材料',
  '',
  '所有数值和批注均为模拟内容。修改时请另存副本。',
  '在灵元的「科研办公」中分别导入文稿、表格和演示。TeX 源项目请先解压并查阅其中的说明。',
  '',
]
for (const [name, category, title, description] of metadata) {
  const bytes = await readFile(resolve(dir, name))
  const hash = createHash('sha256').update(bytes).digest('hex')
  items.push({
    name,
    category,
    title,
    description,
    bytes: bytes.length,
    sha256: hash,
    data: bytes.toString('base64'),
  })
  parts[name] = bytes
  lines.push(title + ' · ' + name, description, 'SHA-256 ' + hash, '')
}
parts['开始练习.txt'] = strToU8('\ufeff' + lines.join('\r\n'))
const payload = JSON.stringify({ format: 'lingyuan.samples', revision, items })
if (payload.length > 710000) throw new Error('Reduce the catalog file size.')
const sig = sign('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' })
if (!verify('sha256', Buffer.from(payload), { key: pub, dsaEncoding: 'ieee-p1363' }, sig))
  throw new Error('Verification failed')
await writeFile(
  resolve(dir, 'catalog.json'),
  JSON.stringify({ signer: 'v1', signature: sig.toString('base64'), payload }) + '\n',
)
await writeFile(
  resolve(dir, 'lingyuan-examples.zip'),
  zipSync(parts, { level: 0, mtime: new Date(2026, 11, 29, 0, 0, 0) }),
)
console.log('Verified sample catalog', revision, 'with', items.length, 'source files')
