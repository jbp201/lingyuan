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
    pane.setAttribute('aria-busy', String(mode === 'loading'))
    canvas.tabIndex = mode === 'live' ? 0 : -1
    canvas.setAttribute('aria-hidden', String(mode !== 'live'))
    poster.setAttribute('aria-hidden', String(mode === 'live'))
    update(el('status'), title)
    notice.hidden = true
  }
  function fallback(message, retry = false) {
    if (full) void fullscreen()
    renderer?.clear()
    setMode('still', '静态预览')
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

  function onTime(time, duration, running) {
    const frame = Math.round(time * 30)
    const max = Math.round(duration * 30)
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
    if (!running) seek.setAttribute('aria-valuetext', t + ' 秒，第 ' + frame + ' 帧')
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
    const link = nav.find((a) => a.dataset.id === id)
    const title = link.textContent.trim()
    document.body.dataset.piece = id
    document.title = title + ' · 3D 创作工坊 · 灵元'
    update(el('piece-title'), title)
    update(el('number'), String(nav.indexOf(link) + 1).padStart(2, '0'))
    update(el('story'), record.story)
    update(el('layers-count'), String(record.layers))
    update(el('faces-count'), record.faces.toLocaleString('zh-CN'))
    update(el('clips-count'), String(record.motions))
    update(el('project-size'), size(record.project))
    update(el('asset-size'), size(record.glb))
    for (const a of nav) {
      if (a === link) a.setAttribute('aria-current', 'true')
      else a.removeAttribute('aria-current')
    }
    poster.src = './workshop/media/' + id + '.webp'
    poster.alt = title + '的三维预览'
    canvas.setAttribute('aria-label', title + '三维模型。方向键旋转，加减键缩放，空格播放或暂停。')
    for (const [key, suffix] of [
      ['project', '.ly3d'],
      ['asset', '.motion.glb'],
    ]) {
      el(key).href = fileUrl(id, key, suffix)
      el(key).download = title + suffix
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
    renderer.loop = clips[index].loop
    press(repeat, renderer.loop)
    renderer.speed = Number(el('speed').value)
    if (initial) renderer.seek(pieces[activeId].start)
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
    if (activeId !== id) void open(id)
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
    renderer.speed = Number(event.target.value)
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
