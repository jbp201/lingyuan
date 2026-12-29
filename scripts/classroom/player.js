;(() => {
  'use strict'
  const get = (id) => document.getElementById(id)
  const records = JSON.parse(get('records').textContent)
  const teacher = records.every((q) => Number.isInteger(q.correct) && Array.isArray(q.checks))
  const letters = ['A', 'B', 'C']
  const num = (n) => String(n + 1).padStart(2, '0')
  const block = (tag, text) => {
    const node = document.createElement(tag)
    node.textContent = text
    return node
  }
  const answers = records.map(() => ''),
    marked = new Set()
  let current = 0,
    showKey = false,
    grade = false,
    timer
  const output = () => answers.join('\t')
  const titles = records.map((_, i) => 'LY-__QUIZ_ID__-Q' + num(i)).join(',')
  const dialog = document.querySelector('dialog')
  const manual = dialog.querySelector('textarea')
  const submit = get('confirm')
  const options = letters.map((letter, i) => {
    const button = block('button', '')
    button.type = 'button'
    button.append(block('b', letter), block('span', ''))
    button.onclick = () => choose(i)
    get('choices').append(button)
    return button
  })
  const steps = records.map((_, i) => {
    const button = block('button', num(i))
    button.type = 'button'
    button.onclick = () => go(i, true)
    get('steps').append(button)
    return button
  })
  function note(message) {
    clearTimeout(timer)
    get('status').textContent = message
    timer = setTimeout(() => {
      get('status').textContent = ''
    }, 2900)
  }
  function ask(title, hint, caption, act, text) {
    manual.hidden = text === undefined
    manual.value = text || ''
    get('modal-title').textContent = title
    get('modal-hint').textContent = hint
    submit.textContent = caption
    submit.onclick = () => {
      dialog.close()
      act?.()
    }
    get('dismiss').hidden = text !== undefined
    dialog.showModal()
    if (text !== undefined) {
      manual.focus()
      manual.select()
    }
  }
  get('dismiss').onclick = () => dialog.close()
  function correct(i) {
    return teacher && answers[i] === letters[records[i].correct]
  }
  function showSheet() {
    const count = answers.filter(Boolean).length
    get('done').textContent = count + ' / ' + records.length
    document.querySelector('progress').value = count
    for (const [i, b] of steps.entries()) {
      b.setAttribute('aria-current', i === current ? 'step' : 'false')
      b.dataset.selected = String(!!answers[i])
      b.dataset.flagged = String(marked.has(i))
      const result = grade && answers[i] ? (correct(i) ? 'right' : 'wrong') : ''
      b.dataset.result = result
      b.textContent = num(i) + (result === 'right' ? ' ✓' : result === 'wrong' ? ' ×' : '')
      b.setAttribute(
        'aria-label',
        '第 ' +
          (i + 1) +
          ' 题，' +
          (answers[i] ? '已选 ' + answers[i] : '空题') +
          (marked.has(i) ? '，待看' : '') +
          (result === 'right' ? '，正确' : result === 'wrong' ? '，错误' : ''),
      )
      b.title = records[i].title
    }
    get('marknext').hidden = !marked.size
    get('marknext').textContent = '回看待看题（' + marked.size + '）'
    get('missed').disabled = count === records.length
    get('missed').textContent = count === records.length ? '全部已作答' : '定位下一道空题'
    get('copy').disabled = get('export').disabled = !count
    get('clear').disabled = !count && !marked.size
    get('grade').hidden = !teacher
    get('grade').disabled = !count
    get('grade').textContent = grade ? '收起整卷结果' : '核对整张答题卡'
    get('score').hidden = !grade
    if (grade) {
      const right = records.filter((_, i) => correct(i)).length
      get('score').textContent =
        '已答对 ' +
        right +
        ' 题，答错 ' +
        (count - right) +
        ' 题，留空 ' +
        (records.length - count) +
        ' 题。正确率 ' +
        (count ? Number(((100 * right) / count).toFixed(1)) + '%' : '未计算') +
        '，只统计已作答题目。'
    }
  }
  function paint() {
    const row = records[current]
    get('crumb').textContent = row.name + '　/　' + row.id
    get('number').textContent = num(current) + ' / ' + records.length
    get('group').textContent = row.group
    get('title').textContent = row.title
    get('material').textContent = row.sample
    get('prompt').textContent = row.prompt
    get('flag').textContent = marked.has(current) ? '取消待看' : '标记待看'
    get('flag').setAttribute('aria-pressed', String(marked.has(current)))
    for (const [i, b] of options.entries()) {
      b.lastElementChild.textContent = row.choices[i]
      b.setAttribute('aria-pressed', String(answers[current] === letters[i]))
      b.dataset.answer = String(showKey && row.correct === i)
    }
    get('before').disabled = current === 0
    get('next').textContent = current === records.length - 1 ? '看答题卡' : '下一题'
    get('reveal').hidden = !teacher
    get('reveal').textContent = showKey ? '收起解析' : '看解析'
    const hint = get('explain')
    hint.hidden = !showKey
    hint.replaceChildren()
    if (showKey && teacher) {
      hint.append(
        block('strong', '参考答案　' + letters[row.correct] + ' · ' + row.choices[row.correct]),
        ...row.checks.map((s) => block('p', s)),
      )
    }
    showSheet()
  }
  function go(i, focus = false) {
    if (i < 0 || i >= records.length) return
    current = i
    showKey = false
    paint()
    const card = get('question')
    if (focus) card.focus({ preventScroll: true })
    if (focus || card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' })
  }
  function seek(criterion) {
    for (let n = 1; n <= records.length; n++) {
      const i = (current + n) % records.length
      if (criterion(i)) return go(i, true)
    }
  }
  function choose(i) {
    answers[current] = answers[current] === letters[i] ? '' : letters[i]
    if (!answers.some(Boolean)) grade = false
    paint()
  }
  get('flag').onclick = () => {
    if (marked.has(current)) marked.delete(current)
    else marked.add(current)
    paint()
  }
  get('before').onclick = () => go(current - 1)
  get('next').onclick = () => {
    if (current !== records.length - 1) return go(current + 1)
    get('answers').focus({ preventScroll: true })
    get('answers').scrollIntoView({ block: 'start' })
  }
  get('marknext').onclick = () => seek((i) => marked.has(i))
  get('missed').onclick = () => seek((i) => !answers[i])
  get('reveal').onclick = () => {
    if (teacher) {
      showKey = !showKey
      paint()
      if (showKey) get('explain').scrollIntoView({ block: 'nearest' })
    }
  }
  get('grade').onclick = () => {
    if (teacher && answers.some(Boolean)) {
      grade = !grade
      showSheet()
    }
  }
  get('clear').onclick = () =>
    ask('清空本页作答？', '所有选择和待看标记将清空。已导出的文件不受影响。', '确认清空', () => {
      grade = false
      answers.fill('')
      marked.clear()
      go(0, true)
    })
  get('copy').onclick = async () => {
    const text = output()
    try {
      await navigator.clipboard.writeText(text)
      note('已复制 16 格，按值粘贴到空行的 C 列。')
    } catch {
      ask('复制作答行', '请复制下方整行，包括题目间的空位。', '完成', undefined, text)
    }
  }
  function download(name, type, data) {
    const link = document.createElement('a')
    link.download = name
    const url = URL.createObjectURL(new Blob([data], { type }))
    link.href = url
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 12000)
  }
  function exportCsv() {
    download(
      '灵元课堂作答-16题.csv',
      'text/csv;charset=utf-8',
      '\ufeff' + titles + '\r\n' + answers.join(',') + '\r\n',
    )
  }
  get('export').onclick = exportCsv
  async function parseCsv(file) {
    if (file.size > 2048) throw Error()
    const lines = (await file.text())
      .replace(/^\ufeff/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\n+$/, '')
      .split('\n')
    const row = lines[1]?.split(',').map((v) => v.toUpperCase())
    if (
      lines.length !== 2 ||
      lines[0] !== titles ||
      row?.length !== records.length ||
      !row.every((x) => x === '' || letters.includes(x))
    )
      throw Error()
    return row
  }
  if (teacher) globalThis.lyClassroomRegister(records, parseCsv, download)
  get('load').onclick = () => get('file').click()
  get('file').onchange = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const row = await parseCsv(file)
      ask(
        '读入这张答题卡？',
        '文件有 ' + row.filter(Boolean).length + ' 道已答题。确认后将替换当前选择和待看标记。',
        '读入',
        () => {
          grade = false
          marked.clear()
          answers.splice(0, answers.length, ...row)
          go(0, true)
          note('答题卡已读入')
        },
      )
    } catch {
      note('请选择本版练习导出的答题卡 CSV。原有作答已保留。')
    }
  }
  document.addEventListener('keydown', (e) => {
    if (
      document.querySelector('dialog[open]') ||
      e.defaultPrevented ||
      e.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey ||
      e.repeat
    )
      return
    const letter = letters.indexOf(e.key.toUpperCase())
    if (letter >= 0) {
      e.preventDefault()
      choose(letter)
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      go(current + (e.key === 'ArrowRight' ? 1 : -1))
    }
  })
  paint()
})()
