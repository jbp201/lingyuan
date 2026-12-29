;(() => {
  const area = document.getElementById('handbook')
  if (!area) return
  const field = area.querySelector('#book-q')
  const reset = area.querySelector('#book-reset')
  const expand = area.querySelector('#book-expand')
  const count = area.querySelector('#book-count')
  const empty = area.querySelector('#book-empty')
  const normalize = (value) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
  const entries = Array.from(area.querySelectorAll('.book-entry')).map((node) => {
    const title = node.querySelector('summary')
    const excerpt = document.createElement('span')
    excerpt.className = 'book-match'
    excerpt.hidden = true
    title.append(excerpt)
    const sections = Array.from(
      node.querySelectorAll(
        '.book-body p,.book-body h4,.book-body h5,.book-body li,.book-body tr,.book-body pre',
      ),
    ).map((section) => section.textContent.trim().replace(/\s+/g, ' '))
    return { node, excerpt, sections, index: normalize(node.textContent) }
  })
  const current = () => entries.filter((r) => !r.node.hidden)
  function refresh() {
    const visible = current()
    expand.disabled = !visible.length
    expand.textContent = visible.length && visible.every((item) => item.node.open) ? '全部收起' : '全部展开'
  }
  function search() {
    const parts = normalize(field.value).trim().split(' ').filter(Boolean)
    let matches = 0
    for (const item of entries) {
      const hit = parts.every((token) => item.index.includes(token))
      item.node.hidden = !hit
      item.excerpt.hidden = true
      if (!hit) continue
      matches++
      if (!parts.length) continue
      const score = (t) => parts.reduce((n, k) => n + Number(normalize(t).includes(k)), 0)
      let best = 0,
        line = ''
      for (const text of item.sections) {
        const value = score(text)
        if (value > best) {
          line = text
          best = value
        }
        if (best === parts.length) break
      }
      if (!line) continue
      const pos = Math.min(...parts.map((t) => normalize(line).indexOf(t)).filter((n) => n >= 0))
      const start = Math.max(0, pos - 24)
      item.excerpt.textContent =
        (start ? '…' : '') + line.slice(start, start + 94) + (line.length > start + 94 ? '…' : '')
      item.excerpt.hidden = false
    }
    count.textContent = parts.length
      ? '匹配 ' + matches + ' / ' + entries.length + ' 章'
      : '共 ' + entries.length + ' 章'
    empty.hidden = !!matches
    reset.disabled = !field.value
    refresh()
  }
  field.addEventListener('input', search)
  reset.addEventListener('click', () => {
    field.value = ''
    search()
    field.focus()
  })
  expand.addEventListener('click', () => {
    const visible = current()
    const open = !visible.every((item) => item.node.open)
    for (const { node } of visible) node.open = open
    refresh()
  })
  for (const { node } of entries) node.addEventListener('toggle', refresh)
  function navigate(hash) {
    if (!hash.startsWith('#chapter-')) return
    const item = entries.find((item) => '#' + item.node.id === hash)
    if (!item) return
    if (item.node.hidden) {
      field.value = ''
      search()
    }
    item.node.open = true
    requestAnimationFrame(() => item.node.scrollIntoView({ block: 'start' }))
  }
  document.addEventListener('click', (event) => {
    const anchor = event.target.closest?.('a[href^="#chapter-"]')
    if (anchor) navigate(anchor.hash)
  })
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      field.focus()
      field.select()
    } else if (event.key === 'Enter' && event.target === field) {
      const first = current()[0]
      if (first) {
        first.node.open = true
        first.node.scrollIntoView({ block: 'start' })
      }
    }
  })
  window.addEventListener('hashchange', () => navigate(location.hash))
  let closed = []
  window.addEventListener('beforeprint', () => {
    closed = current().filter((item) => !item.node.open)
    for (const { node } of closed) node.open = true
  })
  window.addEventListener('afterprint', () => {
    for (const { node } of closed) node.open = false
    closed = []
  })
  search()
  navigate(location.hash)
})()
