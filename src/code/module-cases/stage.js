// This fixed file is the only document script in the opaque project frame.
// Every module instance lives in a short-lived worker without a DOM.
function runModuleCaseStage(token, bootstrap) {
  const link = new MessageChannel()
  const host = link.port1
  const url = URL.createObjectURL(new Blob([bootstrap], { type: 'text/javascript' }))
  let job,
    active,
    cursor = 0
  const stop = () => {
    if (active) {
      clearTimeout(active.timer)
      active.port.close()
      active.worker.terminate()
      active = undefined
    }
  }
  const close = () => {
    stop()
    URL.revokeObjectURL(url)
    host.close()
    job = undefined
  }
  addEventListener('pagehide', close, { once: true })
  host.onmessage = ({ data }) => {
    if (data === 'stop') {
      close()
      return
    }
    if (active || data.index !== cursor) return
    if (!job) job = { program: data.program, name: data.name, limits: data.limits }
    const index = cursor++
    const finish = (result) => {
      if (!active || active.index !== index) return
      stop()
      host.postMessage({ index, result })
    }
    try {
      const channel = new MessageChannel()
      const worker = new Worker(url)
      const timer = setTimeout(() => finish('timeout'), job.limits.milliseconds)
      active = { worker, timer, index, port: channel.port1 }
      channel.port1.onmessage = (e) => finish(e.data)
      channel.port1.onmessageerror = () => finish('invalid')
      worker.onerror = (event) => {
        event.preventDefault()
        finish('unavailable')
      }
      worker.postMessage({ program: job.program, name: job.name, args: data.args, limits: job.limits }, [
        channel.port2,
      ])
    } catch {
      if (active) finish('unavailable')
      else {
        host.postMessage({ index, result: 'unavailable' })
        close()
      }
    }
  }
  parent.postMessage(token, '*', [link.port2])
}
