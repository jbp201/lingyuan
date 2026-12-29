// Kept independent of WebGL so navigation, downloads and still images also work on older devices.
;(() => {
  'use strict'
  const pieces = {
    cargo: {
      layers: 114,
      faces: 16644,
      motions: 1,
      project: 44174,
      glb: 703076,
      start: 2.15,
      story: '两侧拉扣先松开，箱盖再绕铰链抬起。转到上方，看看三枚能量模块怎样嵌入内舱。',
      still: '双侧拉扣和箱盖有独立转轴。打开后，三枚能量模块并排嵌在内舱里。',
    },
    drone: {
      layers: 57,
      faces: 7708,
      motions: 1,
      project: 24797,
      glb: 325572,
      start: 2.3,
      story: '两组叶片反向旋转，机身升空，镜头扫过前方。切到半速播放，观察两侧信号灯交替亮起。',
      still: '左右升力环内有反向旋转的叶片，前方镜头和天线上的信号灯各自带有动画轨道。',
    },
    lamp: {
      layers: 71,
      faces: 7652,
      motions: 2,
      project: 28171,
      glb: 207872,
      start: 0.54,
      story: '黄铜提手绕两枚插销来回摆动，幅度逐渐减小。切换到「光芯巡转」，看看玻璃罩里的琥珀棱晶。',
      still: '黄铜提手绕两枚插销摆动。玻璃罩里的琥珀棱晶沿纵轴旋转，两个动作可分别编辑。',
    },
    explode: {
      layers: 71,
      faces: 7652,
      motions: 1,
      project: 29370,
      glb: 211684,
      kit: 1097583,
      units: 5,
      items: 27,
      quantity: 60,
      start: 0,
      story:
        '底座固定，另外四组依次分开。点编号或步骤可定位，切换方向会保留当前姿态。下载的 GLB 含完整拆解、停留和复装。',
      still: '点四个步骤查看引航灯的装拆位置。下载样例包可核对完整动作、八页图解和备料清单。',
    },
    port: {
      layers: 307,
      faces: 31796,
      motions: 3,
      project: 118972,
      glb: 1293108,
      start: 2.15,
      story: '飞艇系在浮岛上，栈桥两旁摆着补给匣与引航灯。点右上角的准星，跟随三个动作切换特写。',
      still: '巡游艇停靠在浮岛上方，栈桥两侧分列着补给匣与引航灯。项目包含三个可编辑动作。',
    },
  }
  const el = (id) => document.getElementById(id)
  const pane = el('viewer')
  const canvas = el('model')
  const poster = el('poster')
  const clip = el('clip')
  const toggle = el('toggle')
  const seek = el('seek')
  const repeat = el('repeat')
  const wire = el('wire')
  const detail = el('detail')
  const expand = el('expand')
  const lesson = el('assembly')
  const guides = el('guides')
  const labels = el('labels')
  const openFrame = Number(lesson.dataset.open)
  const steps = Array.from(el('stops').children, (node) => ({
    node,
    code: node.dataset.code,
    title: node.querySelector('span').textContent,
    from: Number(node.dataset.start),
    to: Number(node.dataset.end),
    count: Number(node.dataset.qty),
  }))
  let order = steps
  let inward = false
  let activeStep
  let currentFrame = 0
  let physical = 0
  let preferredSpeed
  const pins = new Map()
  const notice = el('notice')
  const nav = Array.from(el('pieces').querySelectorAll('a'))
  const offline = window.LY_OFFLINE
  const rawFolder = location.protocol === 'file:' && !offline
  const assets = './workshop/models/'
  const saved = new Map()
  const localLinks = new Map()
  let ticket = 0
  let pending
  let renderer
  let script
  let activeId
  let clips = []
  let visible = true
  let broken = false
  let full = false
  let context
  const lowMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const appearance = matchMedia('(prefers-color-scheme: dark)')
  let autoplay = !lowMotion.matches && !navigator.connection?.saveData
  let savedTheme
  try {
    savedTheme = localStorage.getItem('lingyuan.workshop.theme')
  } catch {}
  let dark = savedTheme ? savedTheme === 'dark' : appearance.matches
  const setLabel = (button, text) => {
    button.title = text
    button.setAttribute('aria-label', text)
  }
  const press = (button, active) => button.setAttribute('aria-pressed', String(active))
  const update = (element, value) => {
    if (element.textContent !== value) element.textContent = value
  }
  const size = (bytes) =>
    bytes >= 1048576 ? (bytes / 1048576).toFixed(2) + ' MB' : Math.round(bytes / 1024) + ' KB'

  function theme() {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]').content = dark ? '#101321' : '#f8f9ff'
    setLabel(el('theme'), dark ? '切换到浅色模式' : '切换到深色模式')
    renderer?.theme(dark)
  }
  theme()
  el('theme').hidden = false
  el('theme').addEventListener('click', () => {
    dark = !dark
    savedTheme = dark ? 'dark' : 'light'
    try {
      localStorage.setItem('lingyuan.workshop.theme', savedTheme)
    } catch {}
    theme()
  })
  appearance.addEventListener?.('change', (event) => {
    if (!savedTheme) {
      dark = event.matches
      theme()
    }
  })

  if (offline) {
    document.querySelectorAll('[data-online]').forEach((link) => {
      if (link.classList.contains('logo')) {
        link.removeAttribute('href')
        link.removeAttribute('aria-label')
      } else link.hidden = true
    })
    document.querySelector('.offline-label').hidden = false
  }

  function showFull(on) {
    full = on
    document.documentElement.classList.toggle('expanded', on)
    pane.classList.toggle('expanded', on)
    press(expand, on)
    setLabel(expand, on ? '退出全屏' : '全屏查看')
    for (const node of document.querySelectorAll('.top,footer,.continue,#gallery > :not(.viewer)'))
      node.inert = on
    expand.focus({ preventScroll: true })
  }
  async function fullscreen() {
    if (full) {
      if (document.fullscreenElement === pane) await document.exitFullscreen().catch(() => {})
      showFull(false)
    } else {
      showFull(true)
      if (document.fullscreenEnabled && pane.requestFullscreen) {
        try {
          await pane.requestFullscreen({ navigationUI: 'hide' })
        } catch {
          /* CSS expansion stays usable. */
        }
      }
    }
  }
  expand.addEventListener('click', fullscreen)
  document.addEventListener('fullscreenchange', () => showFull(document.fullscreenElement === pane))
  document.addEventListener('keydown', (event) => {
    if (full && event.key === 'Escape' && !document.fullscreenElement) showFull(false)
  })

  function setMode(mode, title) {
    pane.dataset.mode = mode
    lesson.inert = mode === 'loading'
    el('still-start').hidden = activeId !== 'explode' || mode !== 'still'
    el('replay').hidden = mode !== 'live'
    pane.setAttribute('aria-busy', String(mode === 'loading'))
    canvas.tabIndex = mode === 'live' ? 0 : -1
    canvas.setAttribute('aria-hidden', String(mode !== 'live'))
    poster.setAttribute('aria-hidden', String(mode === 'live'))
    update(el('status'), title)
    notice.hidden = true
    if (activeId === 'explode' && mode !== 'loading') displayStep(currentFrame, inward, true)
  }
  function fallback(message, retry = false) {
    if (full) void fullscreen()
    renderer?.clear()
    const demo = activeId === 'explode'
    setMode('still', demo ? '分步图解' : '静态预览')
    if (demo && !context && !rawFolder) message = '未启用 WebGL 2，可逐步看图。'
    update(el('story'), pieces[activeId].still)
    notice.textContent = message
    if (rawFolder && document.querySelector('.offline-link')) {
      const zip = document.createElement('a')
      zip.href = document.querySelector('.offline-link').href
      zip.download = 'lingyuan-workshop.zip'
      zip.textContent = '获取离线包 ↓'
      notice.append(zip)
    } else if (retry) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = '重试'
      button.addEventListener('click', () => (broken ? location.reload() : open(activeId)))
      notice.append(button)
    } else {
      const large = document.createElement('a')
      large.href = poster.src
      large.target = '_blank'
      large.rel = 'noopener noreferrer'
      large.textContent = '查看大图 ↗'
      notice.append(large)
    }
    notice.hidden = false
  }

  function engine() {
    if (!script)
      script = new Promise((resolve, reject) => {
        const entry = document.createElement('script')
        entry.src = './workshop/runtime.js'
        entry.onload = () => resolve(window.LingyuanWorkshop)
        entry.onerror = () => {
          script = undefined
          entry.remove()
          reject(new Error('运行组件加载失败'))
        }
        document.head.append(entry)
      })
    return script
  }

  function unpack(encoded) {
    const raw = atob(encoded)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return bytes.buffer
  }

  // Local files have opaque origins. Blob URLs keep the download in this
  // document instead of navigating away to display raw project JSON.
  function fileUrl(id, key, suffix) {
    const name = id + suffix
    if (!offline) return assets + name
    if (!localLinks.has(name)) {
      const bytes = unpack(offline[id][key])
      if (key === 'asset') saved.set(id, bytes)
      localLinks.set(name, URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })))
    }
    return localLinks.get(name)
  }

  async function readModel(id, signal) {
    if (saved.has(id)) return saved.get(id)
    if (offline) return unpack(offline[id].asset)
    const response = await fetch(assets + id + '.motion.glb', { signal, credentials: 'omit' })
    if (!response.ok) throw new Error('载入失败')
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength !== pieces[id].glb) throw new Error('模型不完整')
    saved.set(id, buffer)
    return buffer
  }

  // The same four stops drive the live mixer, the accessible controls and
  // the pre-rendered poses on devices without WebGL 2.
  function showDiagram(index) {
    const src = './workshop/media/explode-' + index + '.webp'
    if (poster.getAttribute('src') !== src) poster.src = src
    const large = notice.querySelector('a[target="_blank"]')
    if (large) large.href = poster.src
    poster.alt =
      '霁火引航灯，' +
      (!index
        ? '全部合拢'
        : index === steps.length
          ? '全部展开'
          : steps
              .slice(0, index)
              .map((s) => s.title)
              .join('、') + '已移开')
  }
  function setLesson(on) {
    update(el('mode-name'), on ? '3D 装拆演示' : '3D 创作工坊')
    el('lesson-link').setAttribute('href', on ? '#lamp' : '#explode')
    update(el('lesson-label'), on ? '看常规动作' : '试拆引航灯')
    lesson.hidden = labels.hidden = el('direction').hidden = el('kit').hidden = !on
    el('clip-label').hidden = on
    setLabel(repeat, on ? '往返循环' : '循环播放')
    setLabel(el('begin'), '回到动作开头')
    seek.setAttribute('aria-label', on ? '装拆进度' : '动作进度')
    guides.replaceChildren()
    pins.clear()
    if (!on) return
    el('kit').href = fileUrl('explode', 'kit', '.sample.zip')
    update(el('kit-size'), size(pieces.explode.kit))
    setLabel(labels, '隐藏部件指引')
    press(labels, true)
    guides.removeAttribute('hidden')
    displayStep(autoplay && context && !rawFolder ? 0 : openFrame, false, true)
  }
  function displayStep(frame, reverse, force = false) {
    if (inward !== reverse || force) {
      inward = reverse
      order = reverse
        ? [...steps].reverse().map((s) => ({ ...s, from: openFrame - s.to, to: openFrame - s.from }))
        : steps
      const prior = document.activeElement
      const restore = el('stops').contains(prior)
      el('stops').replaceChildren(
        ...order.map(({ node, title }, i) => {
          update(node.querySelector('b'), String(i + 1).padStart(2, '0'))
          setLabel(node, (inward ? '复装' : '拆解') + '第 ' + (i + 1) + ' 步，' + title)
          return node
        }),
      )
      if (restore) prior.focus({ preventScroll: true })
      press(el('outward'), !inward)
      press(el('inward'), inward)
      setLabel(el('begin'), inward ? '回到全部展开' : '回到合拢状态')
      activeStep = undefined
    }
    currentFrame = frame
    const completed = order.filter((s) => s.to <= frame).length
    physical = inward ? steps.length - completed : completed
    if (pane.dataset.mode === 'still') showDiagram(physical)
    const row = [...order].reverse().find((s) => s.from <= frame) ?? order[0]
    const ready = frame === 0
    const done = frame === openFrame
    const state = row.code + '-' + (ready ? 'ready' : done ? 'done' : 'moving')
    if (activeStep?.state === state) return
    activeStep = { ...row, state }
    for (const s of order) {
      press(s.node, !ready && s === row)
      s.node.dataset.past = String(s.to < frame)
    }
    update(el('part-count'), ready ? (inward ? '已展开' : '已合拢') : row.code + ' · ' + row.count + ' 件')
    update(
      el('part-tip'),
      ready
        ? pane.dataset.mode === 'still'
          ? '选择步骤查看本步结束位置。'
          : '点播放继续，或选择步骤直接定位。'
        : row.node.dataset[inward ? 'in' : 'out'],
    )
    setLabel(el('replay'), '重播本步 · ' + row.title)
  }
  function goStep(code) {
    const step = order.find((s) => s.code === code)
    if (!step || activeId !== 'explode') return
    if (pane.dataset.mode === 'live') seekTo(step.to / 30)
    else if (pane.dataset.mode === 'still') displayStep(step.to, inward)
  }
  function changeDirection(back) {
    if (activeId !== 'explode' || inward === back) return
    if (pane.dataset.mode === 'live') renderer.setDirection(back)
    else if (pane.dataset.mode === 'still') displayStep(openFrame - currentFrame, back)
  }
  for (const step of steps) step.node.addEventListener('click', () => goStep(step.code))
  el('outward').addEventListener('click', () => changeDirection(false))
  el('inward').addEventListener('click', () => changeDirection(true))
  el('still-start').addEventListener('click', () => displayStep(0, inward))
  el('replay').addEventListener('click', () => {
    if (activeId !== 'explode' || !renderer?.action || !activeStep) return
    const { from, to } = activeStep
    seekTo(from / 30)
    renderer.play(true, to / 30)
  })
  labels.addEventListener('click', () => {
    const on = labels.getAttribute('aria-pressed') !== 'true'
    press(labels, on)
    setLabel(labels, on ? '隐藏部件指引' : '显示部件指引')
    guides.toggleAttribute('hidden', !on)
    if (on) renderer?.invalidate()
  })
  function svg(tag, attributes) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v))
    return node
  }
  function makePin(code) {
    const step = steps.find((s) => s.code === code)
    const item = svg('g', { 'data-pin': code })
    const leader = svg('path', { class: 'leader' })
    const trail = svg('path', { class: 'trail' })
    const dot = svg('circle', { r: 3 })
    const tag = svg('g', { class: 'tag' })
    const box = svg('rect', { y: -13, height: 26, rx: 7 })
    const caption = svg('text', { y: 4, 'text-anchor': 'middle' })
    if (step) {
      tag.setAttribute('data-jump', '')
      tag.addEventListener('click', () => goStep(code))
    }
    tag.append(box, caption)
    item.append(trail, leader, dot, tag)
    guides.append(item)
    const value = { item, leader, trail, dot, tag, box, caption, name: step?.title ?? '底座' }
    pins.set(code, value)
    return value
  }
  function drawGuides(points) {
    if (activeId !== 'explode' || guides.hasAttribute('hidden')) return
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!width || !height) return
    const compact = width < 540
    const padding = Math.min(Math.floor(height / 2), compact ? 68 : 76)
    const w = compact ? 44 : 86
    const margin = compact ? 10 : 18
    const lanes = [[], []]
    guides.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
    for (const { code, point, origin } of points) {
      const pin = pins.get(code) ?? makePin(code)
      const active = activeStep?.code === code && currentFrame > 0
      const hide =
        Math.abs(point.x) > 1 ||
        Math.abs(point.y) > 1 ||
        Math.abs(point.z) > 1 ||
        ((height < 230 || pane.dataset.zoomed === 'true') && !active)
      pin.item.toggleAttribute('hidden', hide)
      if (hide) continue
      const x = Math.round((1 + point.x) * width * 0.5)
      const y = Math.round((1 - point.y) * height * 0.5)
      const right = Math.abs(point.x) > 0.22 ? point.x > 0 : code === 'A03' || code === 'A04'
      const lane = lanes[Number(right)]
      lane.push({ pin, x, y })
      pin.item.dataset.active = String(active)
      pin.box.setAttribute('width', String(w))
      pin.caption.setAttribute('x', String(w / 2))
      update(pin.caption, (compact ? '' : code + '  ') + pin.name)
      pin.dot.setAttribute('cx', String(x))
      pin.dot.setAttribute('cy', String(y))
      const ox = Math.round((1 + origin.x) * width * 0.5),
        oy = Math.round((1 - origin.y) * height * 0.5)
      pin.trail.setAttribute(
        'd',
        active && Math.hypot(x - ox, y - oy) > 12 ? 'M' + x + ' ' + y + 'L' + ox + ' ' + oy : '',
      )
    }
    for (const [i, lane] of lanes.entries()) {
      lane.sort((a, b) => a.y - b.y)
      const spacing = Math.min(39, Math.max(27, (height - 2 * padding) / Math.max(1, lane.length - 1)))
      let low = padding
      for (const point of lane) {
        point.slot = Math.max(point.y, low)
        low = point.slot + spacing
      }
      let high = height - padding
      for (const { pin, slot, x, y } of lane.reverse()) {
        const ty = Math.round(Math.min(slot, high))
        high = ty - spacing
        const left = i ? width - margin - w : margin
        const edge = i ? left : left + w
        pin.tag.setAttribute('transform', 'translate(' + left + ' ' + ty + ')')
        pin.leader.setAttribute('d', 'M' + edge + ' ' + ty + 'h' + (i ? -8 : 8) + 'L' + x + ' ' + y)
      }
    }
  }

  function onTime(time, duration, running, reverse = false) {
    const frame = Math.round(time * 30)
    const max = Math.round(duration * 30)
    if (activeId === 'explode') displayStep(frame, reverse)
    if (seek.max !== String(max)) {
      seek.max = String(max)
      el('filled').max = max
    }
    if (seek.value !== String(frame)) seek.value = String(frame)
    el('filled').value = frame
    const t = time.toFixed(2)
    update(el('elapsed'), t)
    update(el('length'), duration.toFixed(2))
    if (toggle.dataset.playing !== String(running)) {
      toggle.dataset.playing = String(running)
      setLabel(toggle, running ? '暂停动作' : '播放动作')
    }
    if (!running)
      seek.setAttribute(
        'aria-valuetext',
        (activeId === 'explode' ? (inward ? '复装' : '拆解') + '，' + activeStep.title + '，' : '') +
          t +
          ' 秒，第 ' +
          frame +
          ' 帧',
      )
    else if (seek.hasAttribute('aria-valuetext')) seek.removeAttribute('aria-valuetext')
  }
  function onScale(percent) {
    pane.dataset.zoomed = String(percent > 125)
    update(el('scale'), percent + '%')
    el('in').disabled = percent >= 350
    el('out').disabled = percent <= 46
  }
  function onFailure() {
    broken = true
    ++ticket
    pending?.abort()
    fallback('浏览器的三维画布已暂停，仍可下载作品。', true)
  }

  function details(id) {
    const record = pieces[id]
    const demo = id === 'explode'
    const piece = demo ? 'lamp' : id
    const link = nav.find((a) => a.dataset.id === piece)
    const title = link.textContent.trim()
    const name = demo ? lesson.dataset.title : title
    document.body.dataset.piece = piece
    document.body.dataset.assembly = String(demo)
    setLesson(demo)
    el('speed').value = preferredSpeed ?? (demo ? '0.5' : '1')
    document.title = name + ' · 3D 创作工坊 · 灵元'
    update(el('piece-title'), title)
    update(el('number'), String(nav.indexOf(link) + 1).padStart(2, '0'))
    update(el('story'), record.story)
    update(el('layers-name'), demo ? '组件' : '图层')
    update(el('faces-name'), demo ? '料项' : '三角面')
    update(el('clips-name'), demo ? '网格件数' : '动作')
    update(el('layers-count'), String(demo ? record.units : record.layers))
    update(el('faces-count'), demo ? String(record.items) : record.faces.toLocaleString('zh-CN'))
    update(el('clips-count'), String(demo ? record.quantity : record.motions))
    update(el('project-size'), size(record.project))
    update(el('asset-size'), size(record.glb))
    for (const a of nav) {
      if (a === link) a.setAttribute('aria-current', 'true')
      else a.removeAttribute('aria-current')
    }
    if (demo) showDiagram(physical)
    else {
      poster.src = './workshop/media/' + id + '.webp'
      poster.alt = title + '的三维预览'
    }
    canvas.setAttribute(
      'aria-label',
      name +
        '三维模型。方向键旋转，加减键缩放，空格播放或暂停。' +
        (demo ? 'Page Up 和 Page Down 翻步。' : ''),
    )
    canvas.setAttribute(
      'aria-keyshortcuts',
      'ArrowLeft ArrowRight ArrowUp ArrowDown Space 0' + (demo ? ' PageUp PageDown' : ''),
    )
    for (const [key, suffix] of [
      ['project', '.ly3d'],
      ['asset', '.motion.glb'],
    ]) {
      el(key).href = fileUrl(id, key, suffix)
      el(key).download = name + suffix
    }
  }
  function select(index, initial = false) {
    renderer.select(index)
    detail.hidden = !clips[index].detail
    pane.dataset.focused = String(renderer.focused)
    press(detail, renderer.focused)
    setLabel(detail, renderer.focused ? '返回整个场景' : '聚焦动作部件')
    clip.value = String(index)
    clip.title = clips[index].name
    renderer.loop = activeId === 'explode' ? false : clips[index].loop
    press(repeat, renderer.loop)
    renderer.speed = Number(el('speed').value)
    if (initial)
      renderer.seek(activeId === 'explode' && !autoplay ? renderer.duration : pieces[activeId].start)
    renderer.play(autoplay)
  }
  function activity() {
    renderer?.setActive(visible && !document.hidden)
  }

  async function open(id) {
    const current = ++ticket
    pending?.abort()
    pending = new AbortController()
    activeId = id
    details(id)
    if (rawFolder) return fallback('请完整解压离线包，打开包内的体验页。')
    if (broken) return fallback('浏览器的三维画布已暂停，仍可下载作品。', true)
    if (!context) return fallback('未开启 WebGL 2，当前显示静态图片。')
    setMode('loading', '正在加载模型')
    renderer?.clear()
    try {
      const [runtime, data] = await Promise.all([engine(), readModel(id, pending.signal)])
      if (current !== ticket) return
      if (!renderer) {
        renderer = new runtime.WorkshopStage(canvas, context, {
          dark,
          reduced: lowMotion.matches,
          onTime,
          onScale,
          onFailure,
          onPins: drawGuides,
          splitFrame: openFrame,
        })
      }
      const actions = await renderer.load(data, id, () => current === ticket)
      if (!actions || current !== ticket) return
      clips = actions
      clip.replaceChildren(
        ...clips.map((entry, i) => {
          const option = document.createElement('option')
          option.value = String(i)
          option.textContent = entry.name.split(' · ').pop()
          option.title = entry.name
          return option
        }),
      )
      clip.disabled = clips.length === 1
      press(wire, false)
      setLabel(wire, '查看网格')
      select(0, true)
      activity()
      await new Promise(requestAnimationFrame)
      if (current === ticket) setMode('live', '实时 3D')
    } catch {
      if (current === ticket) {
        saved.delete(id)
        fallback('暂时无法载入三维预览，下载仍可用。', true)
      }
    }
  }

  function route() {
    const value = location.hash.slice(1)
    const id = Object.prototype.hasOwnProperty.call(pieces, value) ? value : 'cargo'
    if (activeId !== id) {
      const changingDemo = activeId && (activeId === 'explode' || id === 'explode')
      void open(id)
      if (changingDemo && !full && pane.getBoundingClientRect().top < 0)
        el('gallery').scrollIntoView({ block: 'start' })
    }
  }
  window.addEventListener('hashchange', route)
  el('pieces').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const i = nav.indexOf(event.target)
    if (i < 0) return
    event.preventDefault()
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? nav.length - 1
          : (i + (event.key === 'ArrowLeft' ? -1 : 1) + nav.length) % nav.length
    nav[next].focus({ preventScroll: true })
    location.hash = nav[next].dataset.id
  })

  function play() {
    if (!renderer?.action) return
    autoplay = !renderer.running
    renderer.play(autoplay)
  }
  function seekTo(t) {
    if (!renderer?.action) return
    autoplay = false
    renderer.play(false)
    renderer.seek(t)
  }
  function zoom(factor) {
    if (renderer?.root) renderer.zoomTo(renderer.zoomLevel() * factor)
  }
  toggle.addEventListener('click', play)
  el('begin').addEventListener('click', () => seekTo(0))
  clip.addEventListener('change', () => select(Number(clip.value)))
  el('speed').addEventListener('change', (event) => {
    preferredSpeed = event.target.value
    if (renderer) renderer.speed = Number(preferredSpeed)
  })
  repeat.addEventListener('click', () => {
    renderer.loop = !renderer.loop
    press(repeat, renderer.loop)
  })
  wire.addEventListener('click', () => {
    const on = wire.getAttribute('aria-pressed') !== 'true'
    renderer.wireframe(on)
    press(wire, on)
    setLabel(wire, on ? '显示材质' : '查看网格')
    update(el('status'), on ? '网格预览' : '实时 3D')
  })
  function focus(on) {
    renderer.focus(on)
    pane.dataset.focused = String(renderer.focused)
    press(detail, renderer.focused)
    setLabel(detail, renderer.focused ? '返回整个场景' : '聚焦动作部件')
  }
  detail.addEventListener('click', () => focus(!renderer.focused))
  el('in').addEventListener('click', () => zoom(1.2))
  el('out').addEventListener('click', () => zoom(1 / 1.2))
  el('restore').addEventListener('click', () => focus(false))
  el('scale').addEventListener('click', () => renderer.zoomTo(1))
  seek.addEventListener('pointerdown', () => {
    autoplay = false
    renderer.play(false)
  })
  seek.addEventListener('input', () =>
    seekTo(seek.value === seek.max ? renderer.duration : Number(seek.value) / 30),
  )
  canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }))
  canvas.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const angle = Math.PI / 18
    switch (event.key) {
      case 'ArrowRight':
        renderer.rotate(angle, 0)
        break
      case 'ArrowLeft':
        renderer.rotate(-angle, 0)
        break
      case 'ArrowUp':
        renderer.rotate(0, -angle)
        break
      case 'ArrowDown':
        renderer.rotate(0, angle)
        break
      case '+':
      case '=':
        zoom(1.2)
        break
      case '-':
        zoom(1 / 1.2)
        break
      case '0':
        focus(false)
        break
      case ' ':
        if (!event.repeat) play()
        break
      case 'Home':
        seekTo(0)
        break
      case 'End':
        seekTo(renderer.duration)
        break
      case 'PageUp':
      case 'PageDown':
        if (activeId !== 'explode') return
        const stop =
          event.key === 'PageDown'
            ? (order.find((s) => s.to > currentFrame)?.to ?? openFrame)
            : ([...order].reverse().find((s) => s.to < currentFrame)?.to ?? 0)
        seekTo(stop / 30)
        break
      default:
        return
    }
    event.preventDefault()
  })

  document.addEventListener('visibilitychange', activity)
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting
      activity()
    }).observe(pane)
  }
  lowMotion.addEventListener?.('change', (event) => {
    if (event.matches) {
      autoplay = false
      renderer?.play(false)
    }
  })
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    onFailure()
  })
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) renderer?.setActive(false)
    else {
      ++ticket
      pending?.abort()
      renderer?.dispose()
      for (const url of localLinks.values()) URL.revokeObjectURL(url)
    }
  })
  window.addEventListener('pageshow', activity)
  try {
    context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' })
  } catch {}
  route()
})()
