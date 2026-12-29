// The caller supplies a verified payload. Catalogue text never enters HTML or SVG markup.
const byId = (id) => document.getElementById(id)
const create = (tag, classes = '', text) => {
  const node = document.createElement(tag)
  if (classes) node.className = classes
  if (text !== undefined) node.textContent = text
  return node
}
const paths = {
  scan: 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5M3 12h18',
  books: 'M4 4h4v16H4zm7 0h3v16h-3zm6 1 4 14',
  database: 'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
  presentation: 'M3 4h18M5 4v12h14V4M8 12l3-3 2 2 3-3M12 16v5m-3 0h6',
  chart: 'M4 4v16h16M8 15l4-6 4 3 5-7',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  message: 'M4 4h16v12H9l-5 4zM8 8h8m-8 4h5',
  sheet: 'M4 4h16v16H4zM4 9h16M4 14h16M10 9v11',
  layers: 'm12 3 10 5-10 5L2 8zM3 12l9 5 9-5M3 16l9 5 9-5',
  board: 'M3 4h18v16H3zM7 8v7m5-7v4m5-4v8',
  list: 'M3 6l1 1 2-2m3 1h11M3 12l1 1 2-2m3 1h11M3 18l1 1 2-2m3 1h11',
  graduation: 'm12 4 10 5-10 5L2 9zM6 12v5q6 5 12 0v-5m3-2v6',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  code: 'm8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16',
  box: 'm12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v9M7 6l9 5',
  camera: 'M3 7h5l1-3h6l1 3h5v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  feather: 'm4 20 12-12M6 18v-6l8-8a4.3 4.3 0 0 1 6 6l-8 8zm5-5h6',
  check: 'M4 12l5 5L20 6',
  microscope: 'M7 3h5v9H7zM9 12v3m5-8a6 6 0 0 1 0 12H7m-3 2h16M4 16h10',
  files: 'M9 4h8l4 4v10H9zM5 7H3v14h13M16 4v5h5',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4m8-4v4m-7 8 2 2 4-4',
  palette: 'M12 3a9 9 0 0 0 0 18c4 0 1-5 4-5 7 0 6-13-4-13M7 12h.2M10 8h.2m4 0h.2M17 12h.2',
  doc: 'M6 3h8l5 5v13H6zM14 3v6h5m-10 4h7m-7 4h5',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11',
  play: 'M7 4l12 8-12 8z',
  copy: 'M8 8h12v13H8zM4 16H3V3h12v1',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  link: 'M9 15l6-6M8 11l-3 3a4 4 0 1 0 5 5l3-3m-2-8 3-3a4 4 0 1 1 5 5l-3 3',
  next: 'M5 12h14m-6-6 6 6-6 6',
  prev: 'M19 12H5m6-6-6 6 6 6',
}
const tones = new Set(['indigo', 'teal', 'blue', 'green', 'violet', 'rose', 'amber'])
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const line = document.createElementNS(ns, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  line.setAttribute('d', Object.hasOwn(paths, name) ? paths[name] : paths.layers)
  svg.append(line)
  return svg
}
function badge(skill) {
  const node = create('span', 'market-icon')
  node.dataset.tone = tones.has(skill.accent) ? skill.accent : 'indigo'
  node.append(icon(skill.icon))
  return node
}
function button(label, action, classes = '', glyph) {
  const b = create('button', classes)
  b.type = 'button'
  if (glyph) b.append(icon(glyph))
  b.append(create('span', '', label))
  b.onclick = action
  return b
}
const norm = (value) => value.normalize('NFKC').trim().toLocaleLowerCase()
const strings = (row) => Array.isArray(row) && row.every((value) => typeof value === 'string')
const string = (value) => typeof value === 'string' && value.trim() !== ''
const usableId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(id)
function validPractice(p) {
  const t = p?.template,
    form = t?.form
  return (
    string(p?.title) &&
    string(p.sample) &&
    strings(p.checks) &&
    p.checks.length === 2 &&
    string(t?.title) &&
    typeof t.roleName === 'string' &&
    t.role === '' &&
    form &&
    [form.topic, form.audience, form.focus, form.constraints].every((v) => typeof v === 'string') &&
    strings(form.spec) &&
    typeof form.check === 'boolean' &&
    Array.isArray(t.fields) &&
    t.fields.every(
      (field) =>
        string(field?.name) &&
        string(field.kind) &&
        strings(field.choices) &&
        typeof field.optional === 'boolean',
    )
  )
}
function indexSkills(data) {
  if (!Array.isArray(data?.skills) || !data.skills.length) throw Error('invalid')
  const seen = new Set()
  return data.skills.map((skill) => {
    if (
      !usableId(skill?.id) ||
      seen.has(skill.id) ||
      ![skill.name, skill.group, skill.description, skill.system].every(string) ||
      !strings(skill.examples)
    )
      throw Error('invalid')
    seen.add(skill.id)
    const practice = validPractice(skill.practice) ? skill.practice : undefined
    const texts = [
      ...(practice
        ? [
            ['演练', practice.title],
            ['练习', practice.sample],
            ['模板', practice.template.title],
          ]
        : []),
      ...skill.examples.map((value) => ['示例', value]),
      ['指令', skill.system],
    ].map(([kind, value]) => ({ kind, value, key: norm(value) }))
    const title = [skill.name, skill.id, skill.description, skill.group].map(norm).join(' ')
    const index = title + ' ' + texts.map((item) => item.key).join(' ')
    return { skill, practice, texts, title, index }
  })
}
function preview(row, words) {
  const hit = words.find((w) => !row.title.includes(w))
  const matched = hit && row.texts.find((t) => t.key.includes(hit))
  const field = matched || row.texts[0]
  const note = create('span', 'market-preview')
  const title = create('span', '', field.kind)
  note.append(title)
  const text = field.value.trim().replace(/\s+/gu, ' ')
  const pos = matched ? norm(text).indexOf(hit) : 0
  const begin = Math.max(0, pos - 10)
  const line = create('span')
  const excerpt = (begin ? '…' : '') + text.slice(begin, begin + 66) + (begin + 66 < text.length ? '…' : '')
  const offset = matched ? excerpt.toLocaleLowerCase().indexOf(hit) : -1
  if (offset === -1) line.textContent = excerpt
  else
    line.append(
      excerpt.slice(0, offset),
      create('mark', '', excerpt.slice(offset, offset + hit.length)),
      excerpt.slice(offset + hit.length),
    )
  note.append(line)
  return note
}
function saveTemplate(row) {
  const content = JSON.stringify(
    { format: 'lingyuan.task-form', version: 1, template: row.practice.template },
    null,
    2,
  )
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }))
  const a = create('a')
  a.href = url
  a.download = row.skill.id + '.lytask.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}

export function setupMarket(verified, saveSkill, intent) {
  const panel = byId('catalog'),
    query = byId('skill-query'),
    practiceOnly = byId('practice-only')
  const list = byId('skill-list'),
    browse = byId('show-skills'),
    practiceButton = byId('show-practice')
  const groups = byId('market-groups'),
    suggestions = byId('market-picks'),
    bar = byId('market-bar')
  const feedback = byId('market-feedback'),
    status = byId('catalog-state'),
    retry = byId('market-retry')
  const dialog = byId('skill-detail'),
    message = byId('market-message'),
    manual = byId('market-manual')
  const manualBox = manual.querySelector('textarea')
  const groupButtons = new Map()
  const session = Date.now().toString(36)
  const originalTitle = document.title
  let rows,
    results = [],
    request,
    group = '',
    ticket = 0
  let current,
    opener,
    timer,
    copyToken = 0,
    returnPoint

  function sharePath(row) {
    const url = new URL(location.href)
    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = 'skill-' + row.skill.id
    return url.href
  }
  function link(row, classes) {
    const a = create('a', classes)
    a.href = '#skill-' + row.skill.id
    a.setAttribute('aria-haspopup', 'dialog')
    a.onclick = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return
      event.preventDefault()
      opener = a
      returnPoint = undefined
      history.pushState({ skillView: session }, '', a.hash)
      present(row)
    }
    return a
  }

  function card(row) {
    const { skill: s, practice } = row
    const node = create('article')
    node.dataset.skill = s.id
    const head = create('div', 'market-row')
    const info = create('div', 'market-info')
    const a = link(row, 'market-title')
    a.append(create('strong', '', s.name))
    a.setAttribute('aria-label', '查看' + s.name + '的使用说明')
    info.append(create('span', 'market-group', s.group), a)
    head.append(badge(s), info)
    if (practice) {
      const flag = create('span', 'market-flag')
      flag.append(icon('play'), '演练')
      head.append(flag)
    }
    const foot = create('div', 'market-row market-card-actions')
    const open = create('span', 'market-route', practice ? '查看演练' : '查看用法')
    open.append(icon('next'))
    const download = button('下载 SKILL.md', () => saveSkill(s), 'market-file', 'download')
    download.title = '下载' + s.name + '的 SKILL.md'
    foot.append(open, download)
    const note = create('div', 'market-card-note')
    node.append(head, create('p', 'market-description', s.description), note, foot)
    row.node = node
    row.anchor = a
    row.note = note
  }

  function makeGroups() {
    const options = ['', ...new Set(rows.map((r) => r.skill.group))]
    for (const value of options) {
      const b = button(
        value || '全部',
        () => {
          group = value
          render(true)
        },
        'market-chip',
      )
      const count = create('small')
      b.append(count)
      b.setAttribute('aria-controls', 'skill-list')
      groupButtons.set(value, { b, count })
      groups.append(b)
      b.onkeydown = (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const len = options.length
        const index =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? len - 1
              : (options.indexOf(value) + (event.key === 'ArrowLeft' ? -1 : 1) + len) % len
        const next = groupButtons.get(options[index]).b
        next.click()
        next.focus({ preventScroll: true })
      }
    }
  }
  function picks() {
    const candidates = rows.filter((r) => r.practice)
    if (!candidates.length) return
    const chosen = ['quote-keeper', 'receipt-queue', 'part-voice']
      .map((id) => candidates.find((r) => r.skill.id === id))
      .filter(Boolean)
    if (!chosen.length) chosen.push(...candidates.slice(0, 3))
    suggestions.append(create('span', '', '试一个案例'))
    for (const row of chosen) {
      const a = link(row, 'market-pick')
      a.append(icon('play'), create('span', '', row.practice.title))
      suggestions.append(a)
    }
  }
  function returnToBar() {
    if (
      bar.getBoundingClientRect().top < 0 ||
      list.getBoundingClientRect().top < bar.getBoundingClientRect().bottom - 2
    )
      panel.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  function render(refocus = false, notice = '') {
    if (!rows) return
    const words = [...new Set(norm(query.value).split(/\s+/u).filter(Boolean))]
    const matched = rows.filter((r) => words.every((w) => r.index.includes(w)))
    const visible = matched.filter((r) => !practiceOnly.checked || r.practice)
    const totals = new Map([['', visible.length]])
    for (const row of visible) totals.set(row.skill.group, (totals.get(row.skill.group) || 0) + 1)
    for (const [key, { b, count }] of groupButtons) {
      b.setAttribute('aria-pressed', String(key === group))
      b.tabIndex = key === group ? 0 : -1
      count.textContent = String(totals.get(key) || 0)
    }
    const exercises = matched.filter((r) => r.practice && (!group || r.skill.group === group)).length
    byId('practice-total').textContent = String(exercises)
    const filtered = !!(words.length || group || practiceOnly.checked)
    byId('market-reset').hidden = !filtered
    results = visible.filter((r) => !group || r.skill.group === group)
    list.replaceChildren(
      ...results.map((row) => {
        if (!row.node) card(row)
        row.note.replaceChildren(preview(row, words))
        return row.node
      }),
    )
    suggestions.hidden = filtered || !suggestions.children.length
    byId('market-empty').hidden = results.length > 0
    byId('market-top').hidden = results.length < 6
    status.textContent =
      notice +
      (group ? group + ' · ' : '') +
      '共 ' +
      results.length +
      ' 项' +
      (practiceOnly.checked ? '演练' : '，' + exercises + ' 项可演练')
    if (refocus) returnToBar()
  }
  function reset(only = false) {
    group = ''
    query.value = ''
    practiceOnly.checked = only
  }
  function clear() {
    reset()
    render(true)
    query.focus({ preventScroll: true })
  }

  async function load() {
    if (rows) return true
    if (request) return request
    status.textContent = '正在读取已签名目录…'
    panel.setAttribute('aria-busy', 'true')
    retry.hidden = true
    request = (async () => {
      try {
        const data = await verified('./skills/catalog.json')
        const fresh = indexSkills(data)
        const total = fresh.filter((r) => r.practice).length
        rows = fresh
        byId('skill-count').textContent = String(rows.length)
        byId('practice-count').textContent = String(total)
        practiceButton.hidden = practiceOnly.parentElement.hidden = !total
        if (!total) practiceOnly.checked = false
        makeGroups()
        picks()
        bar.hidden = false
        byId('catalog-results').replaceWith(status)
        feedback.hidden = true
        byId('market-stamp').hidden = false
        return true
      } catch {
        status.textContent = '没有获取到可验证的技能目录。请重试，或在客户端查看本机技能。'
        retry.hidden = false
        return false
      } finally {
        panel.removeAttribute('aria-busy')
        request = undefined
      }
    })()
    return request
  }
  function expanded(on) {
    panel.hidden = !on
    browse.setAttribute('aria-expanded', String(on))
    browse.replaceChildren(on ? '收起技能 ' : '浏览灵元精选 ', create('span', '', on ? '↑' : '↓'))
  }
  async function show(only = false, id = '') {
    const sequence = ++ticket
    expanded(true)
    reset(only)
    panel.scrollIntoView({ block: 'start', behavior: 'instant' })
    byId('catalog-title').focus({ preventScroll: true })
    if (!(await load()) || sequence !== ticket || panel.hidden) return
    const target = id && rows.find((row) => row.skill.id === id)
    render(false, id && !target ? '未找到分享的技能。' : '')
    if (target && location.hash === '#skill-' + target.skill.id) {
      opener = target.anchor
      if (!dialog.open) target.node.scrollIntoView({ block: 'center', behavior: 'instant' })
      present(target)
    }
  }
  function collapse() {
    ticket++
    expanded(false)
    browse.focus({ preventScroll: true })
    browse.scrollIntoView({ block: 'center', behavior: 'instant' })
    if (location.hash.startsWith('#skill-')) history.replaceState(null, '', '#skills')
  }

  function clearCopy() {
    copyToken++
    clearTimeout(timer)
    message.hidden = manual.hidden = true
    manualBox.value = ''
  }
  async function copy(text, what, source) {
    clearCopy()
    const serial = copyToken
    try {
      await navigator.clipboard.writeText(text)
      if (copyToken !== serial || !dialog.open) return
      message.textContent = '已复制' + what
      message.hidden = false
      timer = setTimeout(() => {
        message.hidden = true
      }, 2200)
    } catch {
      if (copyToken !== serial || !dialog.open) return
      manualBox.value = text
      manual.hidden = false
      manualBox.focus()
      manualBox.select()
      manual.querySelector('button').onclick = () => {
        clearCopy()
        source.focus()
      }
    }
  }
  function copyControl(label, text, what, classes = 'market-copy', glyph = 'copy') {
    return button(label, (e) => copy(text, what, e.currentTarget), classes, glyph)
  }
  function reveal(details) {
    if (!dialog.open || !details.open) return
    const view = byId('detail-scroll')
    const section = details.getBoundingClientRect(),
      area = view.getBoundingClientRect()
    if (section.bottom > area.bottom - 8) view.scrollTop += Math.max(0, section.top - area.top - 12)
  }
  function quizBlock(quiz) {
    const box = create('details', 'market-quiz')
    const summary = create('summary', '', '本机自测')
    const result = create('span', 'market-result', '三选一')
    summary.append(result)
    const field = create('fieldset')
    field.append(create('legend', '', quiz.prompt))
    const feedback = create('p', '', '选择后在本机核对，可以重选。')
    feedback.setAttribute('role', 'status')
    const reset = button(
      '重新作答',
      () => {
        for (const input of choices) input.checked = false
        delete box.dataset.verdict
        result.textContent = '三选一'
        feedback.textContent = '选择后在本机核对，可以重选。'
        reset.hidden = true
        choices[0].focus()
      },
      'market-copy',
    )
    reset.hidden = true
    const choices = quiz.choices.map((choice, i) => {
      const label = create('label')
      const radio = create('input')
      radio.type = 'radio'
      radio.name = 'market-answer'
      radio.value = String(i)
      radio.onchange = () => {
        if (!radio.checked) return
        const right = i === quiz.correct
        box.dataset.verdict = right ? 'right' : 'again'
        result.textContent = right ? '回答正确' : '再想想'
        feedback.textContent = right ? '答对了。可展开核对点复习。' : '还需核对。对照材料再选一次。'
        reset.hidden = false
      }
      label.append(radio, create('span', '', choice))
      field.append(label)
      return radio
    })
    const bottom = create('div', 'market-row')
    bottom.append(feedback, reset)
    box.append(summary, field, bottom)
    box.ontoggle = () => reveal(box)
    return box
  }
  function practiceBlock(row) {
    const { practice: p, skill } = row
    const section = create('section', 'market-case')
    const label = create('div', 'market-case-label')
    label.append(icon('play'), '合成演练')
    const sample = create('p', 'market-sample', p.sample)
    const toggle = create('details', 'market-checks')
    const checks = create('ol')
    for (const check of p.checks) checks.append(create('li', '', check))
    toggle.append(create('summary', '', '展开核对点'), checks)
    toggle.ontoggle = () => {
      toggle.querySelector('summary').textContent = toggle.open ? '收起核对点' : '展开核对点'
      reveal(toggle)
    }
    const tools = create('div', 'market-case-actions')
    tools.append(
      copyControl('复制练习', p.sample, '练习', 'market-primary'),
      button('下载任务模板', () => saveTemplate(row), 'market-secondary', 'download'),
    )
    section.append(label, create('h3', '', p.title), sample, tools)
    if (
      string(p.quiz?.prompt) &&
      strings(p.quiz.choices) &&
      p.quiz.choices.length === 3 &&
      Number.isInteger(p.quiz.correct) &&
      p.quiz.correct >= 0 &&
      p.quiz.correct < 3
    )
      section.append(quizBlock(p.quiz))
    section.append(toggle)
    const guidance = create('div', 'market-guidance')
    const fields = p.template.fields.map((f) => f.name).join('、')
    guidance.append(
      create(
        'p',
        '',
        '导入模板后，须在「使用技能」中手动选择「' + skill.name + '」，再另存模板。同名时请先另存副本。',
      ),
    )
    if (fields) guidance.append(create('p', '', '填写项 · ' + fields))
    section.append(guidance)
    return section
  }
  function usageBlock(row) {
    const { skill: s } = row
    const section = create('section', 'market-usage')
    const heading = create('div', 'market-row')
    heading.append(create('h3', '', '使用说明'), copyControl('复制指令', s.system, '指令'))
    section.append(heading, create('p', 'market-instruction', s.system))
    if (s.examples.length) {
      const examples = create('ul', 'market-examples')
      s.examples.forEach((example, i) => {
        const li = create('li')
        const b = copyControl('复制', example, '示例')
        b.title = '复制示例 ' + (i + 1)
        b.setAttribute('aria-label', b.title)
        li.append(create('span', '', example), b)
        examples.append(li)
      })
      section.append(create('h3', '', '提问示例'), examples)
    }
    return section
  }
  function present(row) {
    clearCopy()
    current = row
    const s = row.skill
    document.title = s.name + ' · 灵元精选'
    byId('detail-icon').replaceChildren(badge(s))
    byId('detail-name').textContent = s.name
    byId('detail-group').textContent = s.group + ' / ' + s.id
    byId('detail-description').textContent = s.description
    const columns = byId('detail-columns')
    columns.replaceChildren()
    dialog.dataset.practice = String(!!row.practice)
    if (row.practice) columns.append(practiceBlock(row))
    columns.append(usageBlock(row))
    const index = results.indexOf(row)
    const previous = button('上一个技能', () => move(-1), 'market-move', 'prev')
    const next = button('下一个技能', () => move(1), 'market-move', 'next')
    previous.title = '上一个技能'
    next.title = '下一个技能'
    previous.disabled = index <= 0
    next.disabled = index < 0 || index >= results.length - 1
    byId('detail-travel').replaceChildren(
      previous,
      create('span', '', index + 1 + ' / ' + results.length),
      next,
    )
    const share = copyControl('复制链接', sharePath(row), '技能链接', 'market-share', 'link')
    share.title = '复制技能链接'
    share.setAttribute('aria-label', '复制技能链接')
    byId('detail-actions').replaceChildren(
      share,
      button('下载 SKILL.md', () => saveSkill(s), 'market-primary', 'download'),
    )
    if (!dialog.open) dialog.showModal()
    byId('detail-scroll').scrollTop = 0
    byId('detail-name').focus({ preventScroll: true })
  }
  function move(delta) {
    const next = results[results.indexOf(current) + delta]
    if (!next) return
    history.replaceState(history.state, '', '#skill-' + next.skill.id)
    present(next)
  }
  function dismiss(user) {
    if (!dialog.open) return
    dialog.close()
    clearCopy()
    document.title = originalTitle
    if (user) {
      if (history.state?.skillView === session) {
        returnPoint = { node: opener, y: window.scrollY }
        history.back()
      } else history.replaceState(history.state, '', '#skills')
    }
    if (opener?.isConnected) opener.focus({ preventScroll: true })
    current = opener = undefined
  }
  function route() {
    if (!location.hash.startsWith('#skill-')) {
      if (dialog.open) dismiss(false)
      const prior = returnPoint
      returnPoint = undefined
      if (prior?.node?.isConnected) {
        requestAnimationFrame(() => {
          if (dialog.open || panel.hidden || !prior.node.isConnected) return
          window.scrollTo({ top: prior.y, behavior: 'instant' })
          prior.node.focus({ preventScroll: true })
        })
      }
      return
    }
    const id = location.hash.slice(7)
    if (current?.skill.id === id) return
    const sameList = !panel.hidden && results.find((row) => row.skill.id === id)
    if (sameList) {
      opener = sameList.anchor
      present(sameList)
      return
    }
    if (dialog.open) dismiss(false)
    void show(false, usableId(id) ? id : '?')
  }
  browse.onclick = () => (panel.hidden ? show() : collapse())
  practiceButton.onclick = () => show(true)
  byId('market-close').onclick = collapse
  byId('market-reset').onclick = byId('market-all').onclick = clear
  byId('market-top').onclick = () => {
    panel.scrollIntoView({ block: 'start', behavior: 'instant' })
    query.focus({ preventScroll: true })
  }
  retry.onclick = () => (location.hash.startsWith('#skill-') ? route() : show(practiceOnly.checked))
  query.oninput = () => render(true)
  practiceOnly.onchange = () => render(true)
  byId('detail-close').onclick = () => dismiss(true)
  dialog.oncancel = (event) => {
    event.preventDefault()
    dismiss(true)
  }
  dialog.onclick = (event) => {
    if (event.target !== dialog) return
    const rect = dialog.getBoundingClientRect()
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dismiss(true)
  }
  window.addEventListener('hashchange', route)
  if (location.hash.startsWith('#skill-')) route()
  else if (intent) void show(intent === 'practice')
}
