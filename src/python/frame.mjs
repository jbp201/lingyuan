// No script or uploaded data executes in this frame. Only a local module worker can receive it.
addEventListener('message', function attach(event) {
  if (event.source !== parent || event.data !== 'lingyuan:python' || !event.ports[0]) return
  removeEventListener('message', attach)
  const control = event.ports[0]
  let kernel
  const close = () => {
    kernel?.terminate()
    kernel = null
  }
  addEventListener('pagehide', close)
  control.onmessage = ({ data }) => {
    if (data.kind === 'stop') {
      close()
      return
    }
    if (data.kind !== 'boot' || kernel) return
    // A module worker in an opaque frame cannot load a blob:null entry script in Chromium.
    // Only the fixed worker bootstrap is encoded. Inputs travel separately on a private port.
    const url = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(data.source)
    try {
      kernel = new Worker(url, { type: 'module', name: 'Lingyuan Python' })
      kernel.onerror = (e) => {
        control.postMessage({ error: e.message || '无法创建离线运行环境' })
        close()
      }
      kernel.postMessage(data.port, [data.port])
    } catch (error) {
      control.postMessage({ error: String(error) })
    }
  }
  control.postMessage({ ready: true })
})
