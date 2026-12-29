import { ipcRenderer } from 'electron'
import { microphoneProcessor } from '../src/listen/captureWorklet'
import {
  interruptionChannel,
  recordingChannel,
  recordingLimit,
  recordingRate,
  type DesktopRecording,
  type RecordingEvent,
  type RecordingStop,
  type Interruption,
} from '../src/platform/recording'

const dialogSelector = '.ly-audio-room[data-ly-page="listen"] dialog.ly-listen-capture[open]'
const consentSelector = 'input[type="checkbox"][data-ly-mic-consent]'
type Gate = {
  event: MouseEvent
  button: HTMLButtonElement
  dialog: HTMLDialogElement
  consent: HTMLInputElement
}
function visible(node: Element) {
  if (!node.isConnected || !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
    return false
  const area = node.getBoundingClientRect()
  if (area.width < 1 || area.height < 1) return false
  // A displaced or covered control must not leave a hidden capture running.
  return node.contains(document.elementFromPoint(area.left + area.width / 2, area.top + area.height / 2))
}
const foreground = (dialog: HTMLDialogElement) =>
  document.visibilityState === 'visible' &&
  document.hasFocus() &&
  dialog.matches(dialogSelector) &&
  dialog.matches(':modal') &&
  visible(dialog) &&
  Array.from(document.querySelectorAll('dialog[open]')).at(-1) === dialog
function stopStream(stream?: MediaStream) {
  for (const track of stream?.getTracks() ?? []) {
    track.onended = null
    track.onmute = null
    track.enabled = false
    track.stop()
  }
}
function cleanFailure(reason: unknown): RecordingStop {
  const code = reason instanceof Error ? reason.name : ''
  if (['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(code)) return 'denied'
  if (['NotFoundError', 'NotReadableError', 'AbortError', 'OverconstrainedError'].includes(code))
    return 'device'
  if (code === 'NotSupportedError') return 'unsupported'
  return 'error'
}

/** Keep the actual MediaStream, its tracks, labels and device settings in
 * the isolated world. Main receives only a random id and a sample budget. */
class Input {
  readonly id = crypto.randomUUID()
  private context?: AudioContext
  private source?: MediaStreamAudioSourceNode
  private stream?: MediaStream
  private meter?: AudioWorkletNode
  private timeout?: ReturnType<typeof setTimeout>
  private monitor?: ReturnType<typeof setInterval>
  private objectUrl = ''
  private done = false
  private live = false
  private ending?: RecordingStop
  private received = 0
  private last = 0
  private observer?: MutationObserver
  constructor(
    private gate: Gate,
    private remaining: number,
    private receive: (message: RecordingEvent) => void,
    private cleared: () => void,
  ) {}

  private send(message: RecordingEvent) {
    try {
      this.receive(message)
    } catch {
      this.stop('discard')
    }
  }
  private check = () => {
    if (this.done || this.ending) return false
    const { dialog, consent } = this.gate
    if (
      !dialog.matches(dialogSelector) ||
      !dialog.isConnected ||
      !consent.checked ||
      !dialog.contains(consent)
    ) {
      this.stop('discard')
      return false
    }
    const cancel = dialog.querySelector<HTMLButtonElement>('button[data-ly-mic-cancel]')
    if (!foreground(dialog) || !cancel || cancel.disabled || !visible(cancel)) {
      this.stop('background')
      return false
    }
    if (this.live) {
      if (this.context?.state !== 'running' || this.stream?.getAudioTracks()[0]?.readyState !== 'live') {
        this.stop('device')
        return false
      }
      if (performance.now() - this.last > 3500) {
        this.stop('timeout')
        return false
      }
    }
    return true
  }

  async start() {
    try {
      if (!this.check()) return
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode) {
        this.stop('unsupported')
        return
      }
      this.timeout = setTimeout(() => this.stop('timeout'), 35000)
      this.monitor = setInterval(this.check, 250)
      this.observer = new MutationObserver(this.check)
      this.observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'inert', 'open', 'data-ly-page'],
      })
      // Load the fixed local worklet before asking for any device access.
      const context = (this.context = new AudioContext({
        sampleRate: recordingRate,
        latencyHint: 'interactive',
      }))
      if (context.sampleRate !== recordingRate || !context.audioWorklet) {
        this.stop('unsupported')
        return
      }
      this.objectUrl = URL.createObjectURL(new Blob([microphoneProcessor], { type: 'text/javascript' }))
      await Promise.all([context.resume(), context.audioWorklet.addModule(this.objectUrl)])
      this.clearUrl()
      if (!this.check()) return
      const meter = (this.meter = new AudioWorkletNode(context, 'lingyuan-local-voice', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        processorOptions: { remaining: this.remaining },
      }))
      meter.onprocessorerror = () => this.stop('error')
      meter.port.onmessage = ({ data }) => {
        if (this.done) return
        if (data?.kind === 'end') {
          this.stop(data.limit ? 'limit' : (this.ending ?? (data.timeout ? 'timeout' : 'error')))
          this.finish()
          return
        }
        if (!this.ending && !this.check()) return
        if (
          data?.kind !== 'chunk' ||
          !(data.pcm instanceof ArrayBuffer) ||
          !data.pcm.byteLength ||
          data.pcm.byteLength > 3200 ||
          data.pcm.byteLength % 2 ||
          !Number.isFinite(data.peak)
        ) {
          this.stop('error')
          return
        }
        if (this.received + data.pcm.byteLength / 2 > this.remaining) {
          this.stop('error')
          return
        }
        this.received += data.pcm.byteLength / 2
        this.last = performance.now()
        this.send({ kind: 'chunk', pcm: data.pcm, peak: Math.max(0, Math.min(1, data.peak)) })
        if (this.received === this.remaining) this.stop('limit')
        else if (!this.done && !this.ending) meter.port.postMessage('observed')
      }
      if (!(await ipcRenderer.invoke(recordingChannel, 'arm', this.id, this.remaining))) {
        this.stop('denied')
        return
      }
      if (!this.check()) return
      const stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          channelCount: { ideal: 1 },
          sampleRate: { ideal: recordingRate },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
      })
      // getUserMedia cannot be aborted. A late result must be released even
      // when the original dialog has already been closed or replaced.
      if (this.done || this.ending) {
        stopStream(stream)
        return
      }
      this.stream = stream
      const track = stream.getAudioTracks()[0]
      if (!track || stream.getTracks().length !== 1 || track.readyState !== 'live') {
        this.stop('device')
        return
      }
      track.onended = track.onmute = () => this.stop('device')
      if (!this.check()) return
      if (!(await ipcRenderer.invoke(recordingChannel, 'started', this.id))) {
        this.stop('denied')
        return
      }
      if (!this.check()) return
      clearTimeout(this.timeout)
      const source = (this.source = context.createMediaStreamSource(stream))
      meter.connect(context.destination)
      this.live = true
      this.last = performance.now()
      source.connect(meter)
      this.send({ kind: 'started' })
    } catch (reason) {
      this.stop(cleanFailure(reason))
    }
  }

  private clearUrl() {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl)
    this.objectUrl = ''
  }
  private finish() {
    if (this.done) return
    this.done = true
    clearTimeout(this.timeout)
    clearInterval(this.monitor)
    this.observer?.disconnect()
    this.observer = undefined
    this.clearUrl()
    stopStream(this.stream)
    this.stream = undefined
    this.source?.disconnect()
    this.source = undefined
    if (this.meter) {
      this.meter.onprocessorerror = null
      this.meter.port.onmessage = null
      this.meter.port.close()
      this.meter.disconnect()
      this.meter = undefined
    }
    void this.context?.close().catch(() => {})
    this.context = undefined
    this.cleared()
    this.send({ kind: 'stopped', reason: this.ending ?? 'error' })
  }
  stop(reason: RecordingStop) {
    if (this.done) return
    if (this.ending) {
      if (reason === 'discard') {
        this.ending = reason
        this.finish()
      }
      return
    }
    this.ending = reason
    clearTimeout(this.timeout)
    clearInterval(this.monitor)
    this.observer?.disconnect()
    // Release the device synchronously, before draining buffered samples.
    stopStream(this.stream)
    this.stream = undefined
    this.source?.disconnect()
    this.source = undefined
    void ipcRenderer.invoke(recordingChannel, 'release', this.id).catch(() => {})
    if (reason === 'discard' || !this.live || !this.meter) {
      this.finish()
      return
    }
    this.timeout = setTimeout(() => this.finish(), 250)
    this.meter.port.postMessage('drain')
  }
}

export function recordingBridge(): DesktopRecording {
  let gesture: Gate | undefined
  let input: Input | undefined
  const agreed = new WeakSet<HTMLInputElement>()
  // Observe the actual browser-dispatched controls in the isolated world.
  // Page-supplied booleans, synthetic events and delayed callbacks cannot
  // authorize capture. No start channel is exposed through generic IPC.
  window.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || event.button !== 0 || !(event.target instanceof Element)) return
      const dialog = event.target.closest<HTMLDialogElement>(dialogSelector)
      if (!dialog || !foreground(dialog)) return
      const consent = dialog.querySelector<HTMLInputElement>(consentSelector)
      if (!consent) return
      if (event.target === consent) {
        if (consent.checked && visible(consent)) agreed.add(consent)
        else agreed.delete(consent)
        return
      }
      const button = event.target.closest<HTMLButtonElement>('button[data-ly-mic-start]')
      if (
        !button ||
        button.disabled ||
        !dialog.contains(button) ||
        !visible(button) ||
        !consent.checked ||
        !agreed.has(consent)
      )
        return
      const action = (gesture = { event, button, dialog, consent })
      setTimeout(() => {
        if (gesture === action) gesture = undefined
      }, 0)
    },
    true,
  )
  const pause = () => input?.stop('background')
  const discard = () => {
    gesture = undefined
    input?.stop('discard')
  }
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') pause()
  })
  for (const event of ['pagehide', 'beforeunload', 'lingyuan:scope-leave', 'lingyuan:sign-out'])
    window.addEventListener(event, discard, true)
  ipcRenderer.on(interruptionChannel, (_event, id: unknown, reason: Interruption) => {
    if (input && input.id === id && ['background', 'discard', 'timeout', 'limit'].includes(reason))
      input.stop(reason)
  })
  return {
    begin(remaining, receive) {
      const action = gesture
      gesture = undefined
      if (
        input ||
        !action ||
        action.event.eventPhase === Event.NONE ||
        !action.event.isTrusted ||
        !navigator.userActivation.isActive ||
        !foreground(action.dialog) ||
        !action.consent.checked ||
        !agreed.has(action.consent) ||
        action.button.disabled ||
        typeof receive !== 'function' ||
        !Number.isInteger(remaining) ||
        remaining < 1 ||
        remaining > recordingLimit
      )
        return false
      const current = new Input(action, remaining, receive, () => {
        if (input === current) input = undefined
      })
      input = current
      void current.start()
      return true
    },
    stop(discard) {
      input?.stop(discard ? 'discard' : 'pause')
    },
  }
}
