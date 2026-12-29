import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { calculator } from './src/studio/sheets/formula.ts'

const verify = (ok) => {
  if (!ok) throw Error('模板与这版答题卡不匹配，请从原始资料包重新打开教师页。')
}
const xml = (bytes) => new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
const descendants = (el, name) => Array.from(el.getElementsByTagNameNS('*', name))
const first = (el, name) => el.getElementsByTagNameNS('*', name)[0]
const element = (doc, name, text) => {
  const node = doc.createElementNS(doc.documentElement.namespaceURI, 'x:' + name)
  if (text !== undefined) node.textContent = String(text)
  return node
}
const position = (cell) => {
  const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(cell.getAttribute('r'))
  return [Number(digits) - 1, Array.from(letters).reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0) - 1]
}

// Only the verified, fixed workbook stored in this page is opened. User inputs are
// 16-column answer rows. No other workbook, formulas or filenames are imported.
function workbook(records, rows) {
  const entries = unzipSync(Uint8Array.from(atob(__REVIEWED_XLSX__), (c) => c.charCodeAt(0)))
  const original = xml(entries['xl/workbook.xml'])
  const sheets = descendants(original, 'sheet').map((meta, i) => {
    const part = 'xl/worksheets/sheet' + (i + 1) + '.xml'
    const doc = xml(entries[part])
    const name = meta.getAttribute('name')
    const cells = descendants(doc, 'c')
    const values = []
    for (const cell of cells) {
      const [r, c] = position(cell)
      while (values.length <= r) values.push([])
      while (values[r].length <= c) values[r].push('')
      const f = first(cell, 'f')
      const v = first(cell, 'v')
      const input = i === 0 && r >= 7 && r < 7 + rows.length && c >= 1 && c <= 17
      if (input) {
        verify(!f && !v)
        const data = c === 1 ? rows[r - 7].code : rows[r - 7].choices[c - 2]
        if (data) {
          // Inline strings preserve aliases such as 001 and never become formulas.
          cell.setAttribute('t', 'inlineStr')
          const line = element(doc, 'is')
          line.append(element(doc, 't', data))
          cell.append(line)
          values[r][c] = data
        }
      } else {
        values[r][c] = f ? '=' + f.textContent : (v?.textContent ?? '')
      }
    }
    return { name, rows: values, cells, doc, part }
  })
  verify(sheets.map((s) => s.name).join('|') === '作答登记|逐题统计|逐人核对|教师答案')
  verify(records.every((item, i) => sheets[3].rows[i + 7][3] === 'ABC'[item.correct]))
  const compute = calculator({ kind: 'sheet', sheets, active: 0 })
  let caches = 0
  const serializer = new XMLSerializer()
  for (const [index, sheet] of sheets.entries()) {
    let changed = false
    for (const cell of sheet.cells) {
      if (!first(cell, 'f')) continue
      const [r, c] = position(cell)
      const result = compute(r, c, index)
      verify(!result.error)
      const v = result.value
      const old = first(cell, 'v')
      if (old) old.remove()
      cell.setAttribute('t', typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : 'str')
      cell.append(element(sheet.doc, 'v', typeof v === 'boolean' ? Number(v) : (v ?? '')))
      changed = true
      caches++
    }
    if (changed) entries[sheet.part] = strToU8(serializer.serializeToString(sheet.doc))
  }
  verify(caches === 957 && compute(4, 19, 0).value === rows.length)
  return zipSync(entries, { level: 5 })
}

function node(tag, text = '') {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
function addBatch(records, parse, download) {
  const open = node('button', '批量登记')
  const panel = node('dialog')
  panel.className = 'batch'
  panel.setAttribute('aria-label', '汇总全班答题卡')
  const heading = node('h2', '汇总全班答题卡')
  const intro = node(
    'p',
    '一次选取 1 至 30 份本版 CSV。文件名只用于本机核对。可修改匿名代号，导出的 Excel 只写入代号、选项和统计。',
  )
  const choose = node('button', '选择答题卡')
  const input = node('input')
  input.hidden = true
  input.type = 'file'
  input.multiple = true
  input.accept = '.csv,text/csv'
  const notice = node('p')
  notice.setAttribute('role', 'status')
  const list = node('div')
  list.className = 'batch-rows'
  const buttons = node('div')
  buttons.className = 'tools'
  const close = node('button', '关闭')
  const save = node('button', '导出全班 Excel')
  save.className = 'primary'
  buttons.append(close, save)
  panel.append(heading, intro, choose, input, notice, list, buttons)
  document.body.append(panel)
  open.setAttribute('aria-haspopup', 'dialog')
  document.getElementById('load').before(open)
  let rows = [],
    loading = false
  const validate = () => {
    const codes = rows.map((r) => r.code.trim().toUpperCase())
    let warning = ''
    if (codes.some((id) => !/^[A-Z0-9][A-Z0-9_-]{0,11}$/.test(id)))
      warning = '请使用不超过 12 位的字母或数字代号，可在中间加入连字符或下划线。'
    else if (new Set(codes).size !== codes.length) warning = '代号重复，请给每一份答题卡分配不同代号。'
    const count = rows.reduce((sum, row) => sum + row.choices.filter(Boolean).length, 0)
    notice.textContent =
      warning ||
      (rows.length
        ? rows.length + ' 份答题卡，共 ' + count + ' 个有效选项。请按下表核对文件和代号。'
        : '选择后，可在下方核对每份答题卡的代号与作答数。')
    notice.className = warning ? 'bad' : ''
    save.disabled = !!warning || !rows.length || loading
    return !save.disabled
  }
  const preview = () => {
    list.replaceChildren()
    for (const [i, row] of rows.entries()) {
      const label = node('label')
      const name = node('span', row.name)
      const field = node('input')
      field.maxLength = 12
      field.value = row.code
      field.setAttribute('aria-label', '第 ' + (i + 1) + ' 份答题卡的代号')
      field.autocomplete = 'off'
      field.oninput = () => {
        row.code = field.value
        validate()
      }
      const done = node('small', '已答 ' + row.choices.filter(Boolean).length + ' / 16')
      label.append(name, field, done)
      list.append(label)
    }
    validate()
  }
  open.onclick = () => {
    validate()
    panel.showModal()
  }
  close.onclick = () => panel.close()
  choose.onclick = () => input.click()
  input.onchange = async () => {
    const files = Array.from(input.files)
    input.value = ''
    if (!files.length) return
    loading = choose.disabled = save.disabled = true
    let n = 0
    try {
      if (files.length > 30) throw Error('count')
      const next = []
      for (const file of files) {
        n++
        next.push({ name: file.name, code: 'S' + String(n).padStart(2, '0'), choices: await parse(file) })
      }
      rows = next
      loading = false
      choose.textContent = '重新选择整批文件'
      preview()
    } catch {
      loading = false
      validate()
      notice.textContent =
        (files.length > 30 ? '一次最多 30 份。' : '第 ' + n + ' 份不是本版答题卡。') +
        '未替换当前列表，请重新选择。'
      notice.className = 'bad'
    } finally {
      choose.disabled = false
    }
  }
  save.onclick = () => {
    if (!validate()) return
    try {
      const file = workbook(
        records,
        rows.map((r) => ({ ...r, code: r.code.trim() })),
      )
      download(
        '灵元课堂登记-' + rows.length + '人.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        file,
      )
      notice.textContent = '已生成 ' + rows.length + ' 人的登记表。请在「逐题统计」中检查结果。'
    } catch {
      notice.className = 'bad'
      notice.textContent = '未能生成登记表。可逐份读入答题卡，复制作答行到包内的空表。'
    }
  }
}
globalThis.lyClassroomRegister = addBatch
