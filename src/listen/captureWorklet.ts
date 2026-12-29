// This fixed module runs in the isolated preload's AudioContext. The browser
// resamples to 16 kHz and mixes to a single channel before process() runs.
export const microphoneProcessor = String.raw`
class LocalVoice extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.left = options.processorOptions.remaining
    this.watchdog = sampleRate * 2
    this.live = true
    this.data = new DataView(new ArrayBuffer(3200))
    this.used = 0
    this.peak = 0
    this.port.onmessage = ({data}) => {
      if (data === 'drain') this.done(false)
      if (data === 'observed') this.watchdog = sampleRate * 2
    }
  }
  flush() {
    if (!this.used) return
    const pcm = this.used === this.data.byteLength ? this.data.buffer : this.data.buffer.slice(0,this.used)
    this.port.postMessage({kind:'chunk',pcm,peak:this.peak},[pcm])
    this.data = new DataView(new ArrayBuffer(3200))
    this.used = 0
    this.peak = 0
  }
  done(limit, timeout=false) {
    if (!this.live) return
    this.live = false
    this.flush()
    this.port.postMessage({kind:'end',limit,timeout})
  }
  process(inputs,outputs) {
    // Nothing captured by the microphone is routed to the speakers.
    for (const output of outputs) for (const channel of output) channel.fill(0)
    if (!this.live) return false
    const mono = inputs[0]?.[0]
    if (!mono) return true
    // Stop producing PCM if the visible UI stops consuming these blocks.
    // The main thread will release the track as soon as it can run again.
    this.watchdog -= mono.length
    if (this.watchdog < 0) {
      this.done(false,true)
      return false
    }
    for (let i=0; i<mono.length; ++i) {
      const x = Number.isFinite(mono[i]) ? Math.min(1,Math.max(-1,mono[i])) : 0
      this.peak = Math.max(this.peak,Math.abs(x))
      this.data.setInt16(this.used,Math.round(x * (x<0 ? 32768 : 32767)),true)
      this.used += 2
      if (this.used === this.data.byteLength) this.flush()
      if (--this.left <= 0) {
        this.done(true)
        return false
      }
    }
    return true
  }
}
registerProcessor('lingyuan-local-voice',LocalVoice)
`.trim()
