// This isolated preload is the complete console UI. There is no page-world
// bridge, web application state, persisted terminal log or model integration.
import { ipcRenderer } from 'electron'
import { Terminal, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import './surface.css'
import { terminalAction, terminalStream, tabLimit, type Action, type Screen } from './protocol'
import { cleanSelection, quoteTime } from '../../src/code/terminal/selection'

type Slot = {
  id: string
  number: number
  term: Terminal
  fit: FitAddon
  pane: HTMLDivElement
  label: HTMLButtonElement
  item: HTMLDivElement
  phase: 'starting' | 'live' | 'ended'
  status: string
}
const palette = (dark: boolean): ITheme => ({
  background: dark ? '#202324' : '#ffffff',
  foreground: dark ? '#eff1f0' : '#1b1e1e',
  cursor: dark ? '#8de1cd' : '#09675e',
  cursorAccent: dark ? '#141617' : '#fff',
  selectionBackground: dark ? '#3c9e8a99' : '#a2dfd099',
  selectionInactiveBackground: dark ? '#607d7788' : '#cdded988',
  black: dark ? '#1f2430' : '#212631',
  red: dark ? '#ff9b98' : '#b42d36',
  green: dark ? '#71d7ab' : '#08704d',
  yellow: dark ? '#eac985' : '#855208',
  blue: dark ? '#97bfff' : '#275fc6',
  magenta: dark ? '#d3acff' : '#863bb0',
  cyan: dark ? '#78d4ea' : '#067187',
  white: dark ? '#d8dbea' : '#596376',
  brightBlack: dark ? '#909cb3' : '#647087',
  brightRed: dark ? '#ffb3a7' : '#c13a46',
  brightGreen: dark ? '#83e5c0' : '#087953',
  brightYellow: dark ? '#f7d799' : '#946413',
  brightBlue: dark ? '#adceff' : '#3267ce',
  brightMagenta: dark ? '#e3c7ff' : '#944cb3',
  brightCyan: dark ? '#a0e5f6' : '#147b94',
  brightWhite: dark ? '#ffffff' : '#1c2230',
})
function mount() {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
  const tabs = get('tabs'),
    screens = get('screens'),
    status = get('state')
  const button = (id: string) => get<HTMLButtonElement>(id)
  const prompt = get<HTMLDialogElement>('confirm')
  const items = new Map<string, Slot>()
  const post = (action: Action) => ipcRenderer.send(terminalAction, action)
  let current: Slot | undefined
  let build = 0,
    dark = false,
    frame = 0
  let activeDecision: (() => void) | undefined
  let inputOwner: string | undefined
  let inputTimer: ReturnType<typeof setTimeout> | undefined
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  const review = get('quote-review')
  const text = get<HTMLTextAreaElement>('quote-text')
  const note = get('quote-note')
  const clock = get('quote-clock')
  let quote:
    | {
        ticket: string
        slot: Slot
        ready: boolean
        sending: boolean
        timer?: ReturnType<typeof setTimeout>
      }
    | undefined
  function quoteButton() {
    button('quote').disabled =
      !!prompt.open || !current || current.phase === 'starting' || !current.term.hasSelection()
  }

  function announce(text?: string) {
    clearTimeout(noticeTimer)
    status.textContent = text ?? current?.status ?? ''
    status.toggleAttribute('data-notice', !!text)
    if (text) noticeTimer = setTimeout(() => announce(), 4000)
    button('interrupt').disabled = current?.phase !== 'live'
    button('new').disabled = items.size >= tabLimit
    button('clear').disabled = !current
    quoteButton()
  }
  function fit() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (!current || current.pane.clientWidth < 48 || current.pane.clientHeight < 32) return
      const { term, fit: plugin, id } = current
      const size = plugin.proposeDimensions()
      if (!size) return
      const columns = Math.min(400, Math.max(12, size.cols))
      const rows = Math.min(160, Math.max(3, size.rows))
      if (term.cols !== columns || term.rows !== rows) term.resize(columns, rows)
      post({ kind: 'fit', id, columns, rows })
    })
  }
  function revoke() {
    clearTimeout(inputTimer)
    inputOwner = undefined
  }
  function active(item: Slot, focus = true) {
    if (quote) release(false)
    revoke()
    current = item
    for (const v of items.values()) {
      v.item.classList.toggle('current', v === item)
      v.pane.classList.toggle('current', v === item)
      v.pane.inert = v !== item
      v.label.setAttribute('aria-selected', String(v === item))
      v.label.tabIndex = v === item ? 0 : -1
    }
    item.label.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    announce()
    fit()
    if (focus && !prompt.open) item.term.focus()
  }
  function release(focus = true, notify = true) {
    const previous = quote
    quote = undefined
    if (previous) {
      clearTimeout(previous.timer)
      if (notify && !previous.sending)
        post({ kind: 'quote-cancel', id: previous.slot.id, ticket: previous.ticket })
      text.value = ''
      text.readOnly = true
      review.hidden = true
      note.textContent = ''
      clock.hidden = true
      clock.textContent = ''
      get('heading').textContent = ''
      get('detail').textContent = ''
      get('snippet').hidden = true
      delete prompt.dataset.quoting
      button('accept').disabled = false
      button('cancel').disabled = false
    }
    activeDecision = undefined
    get('snippet').textContent = ''
    if (prompt.open) prompt.close()
    quoteButton()
    if (focus) current?.term.focus()
    // A timeout or a rejected request can close the review while the
    // user is typing. Keep subsequent keys away from the prompt.
    else if (previous && !previous.sending && document.hasFocus()) screens.focus({ preventScroll: true })
  }
  const clearDecision = () => release()
  function summary() {
    if (!quote || quote.sending) return
    const accept = button('accept')
    try {
      const checked = cleanSelection(text.value)
      accept.disabled = !quote.ready || (!checked.usable && !checked.changed)
      accept.textContent = checked.changed ? '清理并复核' : '加入草稿'
      note.textContent =
        (checked.changed
          ? '有待清理的内容。'
          : checked.usable
            ? '已尝试遮盖敏感信息，请核对。'
            : '请保留可用的错误信息。') +
        ' ' +
        text.value.length +
        ' 字符 · ' +
        text.value.split('\n').length +
        ' 行'
    } catch {
      note.textContent = '请缩短至 8,000 字符、200 行以内。'
      accept.disabled = true
    }
  }
  function choose() {
    const slot = current
    if (!slot || prompt.open || !slot.term.hasSelection()) return
    revoke()
    try {
      // The only selection read in this integration, inside a trusted click.
      const value = cleanSelection(slot.term.getSelection())
      if (!value.text.trim()) {
        announce('请选中一些非空文字。')
        return
      }
      const ticket = crypto.randomUUID()
      const end = performance.now() + quoteTime
      const tick = () => {
        if (quote?.ticket !== ticket) return
        const left = end - performance.now()
        if (left <= 0) {
          release(false)
          announce('选区预览已过期，请重新核对。')
          return
        }
        clock.textContent = '预览 ' + Math.ceil(left / 1000) + ' 秒后关闭'
        quote.timer = setTimeout(tick, Math.min(1000, left))
      }
      quote = { slot, ticket, ready: false, sending: false }
      clock.hidden = false
      tick()
      text.value = value.text
      text.readOnly = false
      text.scrollTop = 0
      text.setSelectionRange(0, 0)
      prompt.dataset.quoting = 'true'
      review.hidden = false
      get('snippet').hidden = true
      get('heading').textContent = '引用到项目助手 · 终端 ' + slot.number
      get('detail').textContent = '正在核对本机项目和草稿…'
      summary()
      prompt.showModal()
      button('cancel').focus()
      prompt.scrollTop = 0
      post({ kind: 'quote-open', id: slot.id, ticket })
    } catch {
      release(false)
      announce('请选取 8,000 字符、200 行以内的终端文字。')
    }
  }
  function append() {
    const q = quote
    if (!q || !q.ready || q.sending || q.slot !== current || !prompt.open) return
    try {
      const checked = cleanSelection(text.value)
      if (checked.changed) {
        text.value = checked.text
        summary()
        note.textContent = '已重新清理，请核对处理后的文字。'
        button('cancel').focus()
        return
      }
      if (!checked.usable) {
        summary()
        return
      }
      q.sending = true
      text.readOnly = true
      button('accept').disabled = true
      button('cancel').disabled = true
      post({ kind: 'quote-confirm', id: q.slot.id, ticket: q.ticket, text: checked.text })
    } catch {
      summary()
    }
  }
  text.addEventListener('input', summary)
  function confirm(heading: string, detail: string, accept: string, execute: () => void, content = '') {
    if (prompt.open) return
    revoke()
    activeDecision = execute
    get('heading').textContent = heading
    get('detail').textContent = detail
    get('snippet').hidden = !content
    get('snippet').textContent = content
    button('accept').textContent = accept
    prompt.showModal()
    button('cancel').focus()
  }
  function close(item: Slot) {
    const finish = () => post({ kind: 'close', id: item.id })
    if (item.phase === 'ended') finish()
    else
      confirm(
        '结束终端 ' + item.number + '？',
        '当前命令和同组子进程都会结束，未保存内容可能丢失。',
        '结束终端',
        finish,
      )
  }
  function interrupt() {
    if (current?.phase !== 'live') return
    post({ kind: 'interrupt', id: current.id })
    current.term.focus()
  }
  const trusted = (button: HTMLButtonElement, action: () => void) =>
    button.addEventListener('click', (event) => {
      if (event.isTrusted && !button.disabled) action()
    })
  trusted(button('new'), () => post({ kind: 'new' }))
  button('quote').addEventListener('mousedown', (event) => event.preventDefault())
  trusted(button('quote'), choose)
  trusted(button('hide'), () => post({ kind: 'hide' }))
  trusted(button('clear'), () => {
    current?.term.clear()
    current?.term.focus()
  })
  trusted(button('interrupt'), interrupt)
  trusted(button('cancel'), clearDecision)
  // Enter normally activates a button at keydown. In the review, wait
  // for release so repeats cannot reach the editor or the command line.
  for (const name of ['accept', 'cancel']) {
    const control = button(name)
    let pressed = false
    control.addEventListener('keydown', (event) => {
      if (!quote || event.key !== 'Enter' || !event.isTrusted || event.isComposing) return
      event.preventDefault()
      if (!event.repeat) pressed = true
    })
    control.addEventListener('blur', () => {
      pressed = false
    })
    control.addEventListener('keyup', (event) => {
      if (!event.isTrusted || event.key !== 'Enter' || !pressed) return
      pressed = false
      if (!quote || event.isComposing || control.disabled) return
      if (name === 'cancel') clearDecision()
      else append()
    })
  }
  trusted(button('accept'), () => {
    if (quote) {
      append()
      return
    }
    const execute = activeDecision
    clearDecision()
    execute?.()
  })
  prompt.addEventListener('cancel', (event) => {
    event.preventDefault()
    if (quote?.sending) return
    clearDecision()
  })

  function add(id: string, number: number) {
    if (items.has(id) || items.size >= tabLimit) return
    const item = document.createElement('div'),
      pane = document.createElement('div')
    const label = document.createElement('button'),
      end = document.createElement('button')
    item.className = 'tab'
    label.setAttribute('role', 'tab')
    label.textContent = 'cmd ' + number
    label.title = '命令提示符 ' + number
    label.id = 'tab-' + number
    pane.id = 'screen-' + number
    label.setAttribute('aria-controls', pane.id)
    pane.setAttribute('role', 'tabpanel')
    pane.setAttribute('aria-labelledby', label.id)
    end.className = 'close'
    end.textContent = '×'
    end.title = '关闭终端 ' + number
    end.setAttribute('aria-label', end.title)
    item.append(label, end)
    tabs.append(item)
    pane.className = 'screen'
    screens.append(pane)
    const term = new Terminal({
      allowProposedApi: false,
      allowTransparency: false,
      cursorBlink: true,
      cursorInactiveStyle: 'outline',
      scrollback: 2400,
      minimumContrastRatio: 4.5,
      fontFamily: 'Consolas, "Microsoft YaHei UI", monospace',
      fontSize: 14,
      lineHeight: 1.12,
      theme: palette(dark),
      windowsPty: { backend: 'conpty', buildNumber: build },
      linkHandler: { activate: () => {} },
      windowOptions: {},
      scrollOnUserInput: true,
    })
    const plugin = new FitAddon()
    const slot: Slot = {
      id,
      number,
      item,
      pane,
      label,
      term,
      fit: plugin,
      phase: 'starting',
      status: '正在启动命令提示符…',
    }
    items.set(id, slot)
    term.loadAddon(plugin)
    // The screen may show arbitrary byte streams. Do not turn its title,
    // hyperlinks, file/clipboard controls or notifications into host actions.
    for (const osc of [0, 2, 7, 8, 9, 52, 777, 1337]) term.parser.registerOscHandler(osc, () => true)
    term.open(pane)
    term.onSelectionChange(() => {
      if (slot === current) quoteButton()
    })
    term.onData((text) => {
      if (!text || slot !== current || slot.phase !== 'live' || prompt.open || inputOwner !== id) return
      post({ kind: 'input', id, text })
    })
    term.attachCustomKeyEventHandler((event) => {
      if (!event.isTrusted || slot !== current || slot.phase !== 'live' || prompt.open) return false
      // Browser-managed clipboard events are accepted only on an explicit paste.
      return !(event.ctrlKey && !event.altKey && (event.code === 'KeyV' || event.code === 'KeyC'))
    })
    trusted(label, () => post({ kind: 'select', id }))
    trusted(end, () => close(slot))
    active(slot)
  }

  function intent(event: Event) {
    if (
      !event.isTrusted ||
      prompt.open ||
      !current ||
      current.phase !== 'live' ||
      !current.pane.contains(event.target as Node)
    )
      return
    inputOwner = current.id
    clearTimeout(inputTimer)
    // IME commits are finalized on the next task by xterm.
    inputTimer = setTimeout(revoke, event.type.startsWith('composition') || event.type === 'input' ? 70 : 0)
  }
  for (const name of [
    'keydown',
    'keyup',
    'keypress',
    'beforeinput',
    'input',
    'compositionstart',
    'compositionupdate',
    'compositionend',
  ])
    document.addEventListener(name, intent, true)
  window.addEventListener('blur', () => {
    revoke()
    if (quote) release(false)
  })
  document.addEventListener(
    'keydown',
    (event) => {
      if (
        !event.isTrusted ||
        event.isComposing ||
        prompt.open ||
        !event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return
      const code = event.code
      if (code === 'Backquote') {
        if (!event.repeat) post({ kind: event.shiftKey ? 'new' : 'hide' })
      } else if (code === 'KeyC' && current) {
        if (current.term.hasSelection()) document.execCommand('copy')
        else if (!event.shiftKey && !event.repeat) interrupt()
      } else if (code === 'KeyW' && event.shiftKey && current) {
        if (!event.repeat) close(current)
      } else if ((code === 'PageDown' || code === 'PageUp') && current) {
        const list = [...items.values()]
        const next = (list.indexOf(current) + (code === 'PageDown' ? 1 : -1) + list.length) % list.length
        post({ kind: 'select', id: list[next].id })
      } else return
      revoke()
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true,
  )
  document.addEventListener(
    'paste',
    (event) => {
      if (quote && prompt.open && event.target === text) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const item = current
      if (
        !event.isTrusted ||
        prompt.open ||
        !item ||
        item.phase !== 'live' ||
        !item.pane.contains(event.target as Node)
      )
        return
      const value = event.clipboardData?.getData('text/plain')
      if (!value) return
      if (
        value.length > 32768 ||
        new TextEncoder().encode(value).length > 32768 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)
      ) {
        announce('内容超过 32 KiB 或包含控制字符，请检查后分段粘贴。')
        return
      }
      const paste = () => {
        if (item !== current || item.phase !== 'live') return
        inputOwner = item.id
        try {
          item.term.paste(value)
        } finally {
          revoke()
        }
      }
      if (/[\r\n\t]/.test(value)) {
        confirm(
          '确认粘贴到当前终端？',
          '换行可能立即执行命令，制表符可能触发补全。请逐行核对。',
          '确认粘贴',
          paste,
          value,
        )
      } else paste()
    },
    true,
  )
  for (const name of ['dragover', 'drop'])
    document.addEventListener(
      name,
      (event) => {
        event.preventDefault()
        event.stopImmediatePropagation()
      },
      true,
    )
  new ResizeObserver(fit).observe(screens)
  window.addEventListener('focus', fit)
  ipcRenderer.on(terminalStream, (_event, msg: Screen) => {
    if (msg.kind === 'quote-drop') {
      if (quote?.ticket === msg.ticket) release(false, false)
      return
    }
    if (msg.kind === 'quote-target') {
      if (
        !quote ||
        quote.ticket !== msg.ticket ||
        quote.slot !== current ||
        quote.slot.id !== msg.id ||
        !prompt.open
      )
        return
      quote.ready = true
      const kind = msg.target.startsWith('current') ? '当前对话' : '新对话'
      const sync = msg.target.endsWith('-local') ? '对话仅保留在本机' : '对话可能同步到配对设备'
      get('heading').textContent = '终端 ' + quote.slot.number + ' → 项目助手 · ' + kind
      get('detail').textContent =
        '项目「' + msg.project + '」 · 仅加入本机草稿。手动发送后交给模型，' + sync + '。'
      summary()
      return
    }
    if (msg.kind === 'visible') {
      build = msg.build
      document.documentElement.dataset.dark = String(msg.dark)
      if (msg.dark !== dark) {
        dark = msg.dark
        for (const item of items.values()) item.term.options.theme = palette(dark)
      }
      fit()
      if (msg.focus && !prompt.open) current?.term.focus()
      return
    }
    if (msg.kind === 'notice') {
      announce(msg.message)
      return
    }
    if (msg.kind === 'add') {
      add(msg.id, msg.number)
      return
    }
    const item = items.get(msg.id)
    if (!item) return
    switch (msg.kind) {
      case 'selected':
        active(item)
        break
      case 'ready':
        item.phase = 'live'
        item.item.classList.add('live')
        item.status = '命令提示符 · Ctrl+C 中断'
        if (current === item) {
          announce()
          if (!prompt.open) item.term.focus()
        }
        break
      case 'data':
        item.term.write(msg.chunk, () => post({ kind: 'ack', id: item.id, bytes: msg.chunk.length }))
        break
      case 'exit':
        item.phase = 'ended'
        item.item.classList.remove('live')
        item.term.options.disableStdin = true
        item.status = msg.reason ?? '已退出 · 代码 ' + String(msg.code)
        item.label.textContent = 'cmd ' + item.number + ' · 已退出'
        item.term.writeln('\r\n[' + item.status + ']')
        if (current === item) announce()
        break
      case 'closed':
        if (quote?.slot === item) release(false)
        if (current === item) {
          current = undefined
          revoke()
        }
        items.delete(item.id)
        item.term.dispose()
        item.item.remove()
        item.pane.remove()
        announce()
        break
    }
  })
  post({ kind: 'ready' })
}

if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', mount, { once: true })
else mount()
