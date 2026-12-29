import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, createPublicKey, verify } from 'node:crypto'
const { zipSync, unzipSync, strToU8 } = createRequire(resolve('package.json'))('fflate')
const here = dirname(fileURLToPath(import.meta.url))
const text = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const edition = '2026122903'
const unpack = JSON.parse(text('site/skills/catalog.json'))
const keys = JSON.parse(text('src/catalog/signers.json'))
assert.equal(unpack.signer, 'v1')
const key = createPublicKey({ key: Buffer.from(keys.v1, 'base64'), type: 'spki', format: 'der' })
assert(
  verify(
    'sha256',
    Buffer.from(unpack.payload),
    { key, dsaEncoding: 'ieee-p1363' },
    Buffer.from(unpack.signature, 'base64'),
  ),
)
const catalog = JSON.parse(unpack.payload)
assert(Number.isSafeInteger(catalog.revision) && catalog.revision >= Number(edition))
const lessonIds = [
  'quote-keeper',
  'report-cluster',
  'review-pair',
  'lecture-proof',
  'mistake-tree',
  'seminar-chair',
  'concept-neighbor',
  'handover-log',
  'receipt-queue',
  'deadline-proof',
  'skip-logic',
  'measure-register',
  'repro-note',
  'sync-walk',
  'subtitle-lines',
  'part-voice',
]
const exercises = lessonIds.map((id) => catalog.skills.find((s) => s.id === id && s.practice?.quiz))
assert(exercises.every(Boolean), 'Every teaching example must be present in the signed catalog')
// Later catalogs can add unrelated roles. Pin the complete reviewed lessons in
// teaching order so a changed question, prompt or answer still requires review.
assert.equal(
  sha(JSON.stringify(exercises)),
  '648a564805b2d1f75c4ab4185745bbac07f1b1bc5fb75c36ed8ed65209bde1dd',
  'Review updated lessons and issue a new classroom edition before shipping',
)
const mark = readFileSync('site/media/mark.svg').toString('base64')
const script = text(join(here, 'player.js')).trim()
const { buildSync } = createRequire(resolve('package.json'))('esbuild')
function teacherModule() {
  const xlsx = Buffer.from(material('灵元练习记录表.xlsx')).toString('base64')
  const source = text(join(here, 'batch.js'))
  const result = buildSync({
    stdin: { contents: source, loader: 'js', resolveDir: process.cwd() },
    target: 'es2021',
    format: 'iife',
    platform: 'browser',
    write: false,
    // Identifier frequency in unrelated, tree-shaken modules must not change
    // either the offline teacher page or its embedded CSP digest.
    minifySyntax: true,
    minifyWhitespace: true,
    bundle: true,
    legalComments: 'none',
    define: { __REVIEWED_XLSX__: JSON.stringify(xlsx) },
  })
  return result.outputFiles[0].text.trim()
}
const template = text(join(here, 'player.html'))
const css = text(join(here, 'player.css')).trim()
const studentTitle = '学生版',
  teacherTitle = '教师版'
const sheets = exercises.map(
  ({
    id,
    name,
    group,
    practice: {
      title,
      sample,
      checks,
      quiz: { prompt, choices, correct },
    },
  }) => ({
    id,
    name,
    group,
    title,
    sample,
    prompt,
    choices,
    correct,
    checks,
  }),
)
for (const row of sheets) {
  assert(row.choices.length === 3 && row.choices[row.correct])
  assert(!row.sample.includes('://'))
}
const quizFingerprint = sha(JSON.stringify(sheets)).slice(0, 12)
function page(teacher) {
  const data = teacher
    ? sheets
    : sheets.map(({ id, name, group, title, sample, prompt, choices }) => ({
        id,
        name,
        group,
        title,
        sample,
        prompt,
        choices,
      }))
  const activity = script.replaceAll('__QUIZ_ID__', quizFingerprint.slice(0, 6).toUpperCase())
  const code = teacher ? teacherModule() + ';\n' + activity : activity
  assert(!code.toLowerCase().includes('</script'))
  const scriptDigest = createHash('sha256').update(code).digest('base64')
  const replacements = {
    EDITION: teacher ? teacherTitle : studentTitle,
    MARK: mark,
    EXEC_HASH: scriptDigest,
    CSS: css,
    JS: code,
    DATA: JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e'),
  }
  const html = template.replace(/__([A-Z_]+)__/g, (_, token) => {
    assert(token in replacements)
    return replacements[token]
  })
  assert(!/<(?:iframe|script|img)[^>]*src=["']https?:/i.test(html))
  return strToU8(html)
}
const args = process.argv.slice(2)
const directory = (name) => {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}
const check = args.includes('--check')
const out = resolve(directory('--out') ?? 'site/classroom')
const input = directory('--inputs')
if (!check) mkdirSync(out, { recursive: true })
assert(check || input, 'Supply a reviewed local source folder using --inputs DIR, or use --check')
const nameOf = (teacher) => 'Lingyuan-Classroom-' + (teacher ? 'Teacher' : 'Student') + '.zip'
const paper = ['灵元课后练习册.docx', '灵元课后练习册.pdf']
const staff = ['教师核对要点.docx', '教师核对要点.pdf', '灵元练习记录表.xlsx']
const prepared = check ? unzipSync(readFileSync(join(out, nameOf(true)))) : null
function material(name) {
  const key = '课堂文档/' + name
  const bytes = check ? prepared[key] : readFileSync(resolve(input, name))
  assert(bytes?.length > 1500 && bytes.length < 20000000, key)
  if (name.endsWith('.pdf')) assert.equal(Buffer.from(bytes.subarray(0, 5)).toString(), '%PDF-')
  else {
    const parts = unzipSync(bytes)
    assert(
      parts['[Content_Types].xml'] &&
        parts[name.endsWith('docx') ? 'word/document.xml' : 'xl/workbook.xml'],
    )
    assert(!Object.keys(parts).some((k) => /vbaProject|externalLinks|embeddings|activeX/i.test(k)))
    for (const [entry, body] of Object.entries(parts)) {
      if (entry.endsWith('.rels'))
        assert(
          !/TargetMode="External"/i.test(Buffer.from(body).toString('utf8')),
          'Remove external relationships in ' + key,
        )
    }
  }
  return bytes
}
const plain = (s) => strToU8('\ufeff' + s.replaceAll('\r\n', '\n').trim().replaceAll('\n', '\r\n') + '\r\n')
const promptSheet = exercises
  .map(({ name, id, practice: p }, i) => {
    const title = String(i + 1).padStart(2, '0') + '　' + name + '　/' + id
    return [
      title,
      p.title,
      '',
      p.sample,
      '',
      p.quiz.prompt,
      ...p.quiz.choices.map((s, k) => 'ABC'[k] + '　' + s),
    ].join('\n')
  })
  .join('\n\n────────────────────────\n\n')
function create(teacher) {
  const files = {}
  const title = teacher ? '教师版' : '学生版'
  files['先读我.txt'] = plain(
    [
      '灵元课堂　·　' + title + '　/　16 项练习',
      '',
      teacher
        ? '仅供教师使用。分发给学生请使用另一个独立的学生包，避免把核对要点和评分表一起发出。'
        : '本包内的练习册和答题页不附参考答案。完成后可与老师讨论，或在灵元内查看核对要点。',
      '',
      '1. 完整解压后，用浏览器打开“灵元课堂 · ' +
        title +
        '.html”。支持手机触屏和电脑键盘，不需要联网，也不要求登录。',
      '2. 每题读材料，点选 A、B 或 C。遇到不确定的题可以先跳过或标记。离开前请导出答题卡。下次点“读入作答”选择同一版导出的 CSV，即可恢复选项。标记只在本页保留。',
      teacher
        ? '3. 在教师页面点「批量登记」，选择最多 30 份学生 CSV，核对代号并导出全班 Excel。也可逐份读入答题卡。要手工汇总，请打开课堂文档内的 Excel，在“作答登记”B8 填匿名代号，将“复制作答行”的内容按值粘贴到 C8，从下一行起登记第二人。最多 30 人。空白另计。'
        : '3. 按老师指定的方式递交 CSV。不要在文件名写入真实姓名、学号或联系方式。打印时可直接使用课堂文档里的 PDF。',
      '4. 需要连续阅读或查找可打开“练习材料.txt”。纸张与屏幕中的示例均为教学模拟。请不要当作正式研究结果。',
      '',
      '课后在灵元工作台继续',
      '打开“技能市场 → 灵元精选 → 带练习”，按角色或题名搜索，再点技能名称。可本机自测、套用专属模板或把示例放入草稿。只有点击发送才会调用所选模型。真实材料应先确认使用权限并移除敏感内容。',
      '安装角色后可在“任务模板 → 导入模板”选择包内对应的 .lytask.json，核对文字，在“使用技能”手动选择同名角色，再点“另存到我的模板”。遇到同名个人指令，先更新到灵元 3.3.0 或以上版本，另存独立副本。',
      '学生版与教师版题序相同。请用相同版本的题册和答题卡。',
      '目录版本 ' + edition + '　·　练习编号 ' + quizFingerprint,
    ].join('\n'),
  )
  files['灵元课堂 · ' + title + '.html'] = page(teacher)
  files['练习材料.txt'] = plain(promptSheet)
  if (teacher)
    files['课堂文档/软件许可.txt'] = plain(
      '灵元课堂使用灵元工作台公式引擎和 fflate。\n\n' +
        text('LICENSE') +
        '\n\nfflate\n' +
        text('node_modules/fflate/LICENSE'),
    )
  for (const n of teacher ? [...paper, ...staff] : paper) files['课堂文档/' + n] = material(n)
  for (const [i, s] of exercises.entries()) {
    const index = String(i + 1).padStart(2, '0')
    const name = '任务模板/' + index + ' ' + s.name + '.lytask.json'
    const form = s.practice.template
    assert(form.role === '' && form.roleName === s.name && !form.id)
    files[name] = strToU8(
      JSON.stringify({ format: 'lingyuan.task-form', version: 1, template: form }, null, 2) + '\n',
    )
  }
  const packed = zipSync(files, { level: 6, mtime: new Date(2026, 11, 29, 12, 0) })
  const filePath = join(out, nameOf(teacher))
  if (directory('--preview')) {
    mkdirSync(directory('--preview'), { recursive: true })
    writeFileSync(join(directory('--preview'), teacher ? 'teacher.html' : 'student.html'), page(teacher))
  }
  if (check)
    assert(
      existsSync(filePath) && sha(readFileSync(filePath)) === sha(packed),
      nameOf(teacher) + ' does not match reviewed inputs',
    )
  else writeFileSync(filePath, packed)
  const read = unzipSync(readFileSync(filePath))
  assert.deepEqual(Object.keys(files), Object.keys(read))
  for (const path of Object.keys(read)) assert.equal(sha(files[path]), sha(read[path]))
  console.log(title, 'verified', Object.keys(read).length, 'entries', packed.length, 'bytes', sha(packed))
  return sha(packed) + '  ' + nameOf(teacher)
}
const hashes = [create(false), create(true)].join('\n') + '\n'
const list = join(out, 'SHA256SUMS.txt')
if (check) assert.equal(text(list), hashes)
else writeFileSync(list, hashes)
