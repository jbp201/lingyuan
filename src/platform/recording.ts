// No MediaStream object, device descriptor or IPC handle crosses this API.
export const recordingRate = 16000
export const recordingLimit = 45 * 60 * recordingRate
export const recordingChannel = 'lingyuan:desktop-microphone'
export const interruptionChannel = 'lingyuan:desktop-microphone-stop'
export type Interruption = 'background' | 'discard' | 'timeout' | 'limit'
export type RecordingStop = Interruption | 'pause' | 'denied' | 'device' | 'unsupported' | 'error'
export type RecordingEvent =
  | { kind: 'started' }
  | { kind: 'chunk'; pcm: ArrayBuffer; peak: number }
  | { kind: 'stopped'; reason: RecordingStop }
export interface DesktopRecording {
  /** Succeeds only during the trusted click on the foreground recording button. */
  begin: (remaining: number, receive: (event: RecordingEvent) => void) => boolean
  /** Synchronously release the device. Discard also drops queued data. */
  stop: (discard: boolean) => void
}

const blockBytes = recordingRate * 2 * 5

/** Hold bounded five-second PCM blocks only in the recording component.
 * The File constructor snapshots its parts before clear() wipes the buffer. */
export class VoiceClip {
  private blocks: Uint8Array<ArrayBuffer>[] = []
  private size = 0
  get samples() {
    return this.size / 2
  }
  append(pcm: ArrayBuffer) {
    if (
      !(pcm instanceof ArrayBuffer) ||
      !pcm.byteLength ||
      pcm.byteLength % 2 ||
      this.size + pcm.byteLength > recordingLimit * 2
    )
      throw new Error('录音数据无效。')
    const data = new Uint8Array(pcm)
    let offset = 0
    while (offset < data.length) {
      const pos = this.size % blockBytes
      if (!pos) this.blocks.push(new Uint8Array(blockBytes))
      const n = Math.min(data.length - offset, blockBytes - pos)
      this.blocks.at(-1)!.set(data.subarray(offset, offset + n), pos)
      this.size += n
      offset += n
    }
  }
  file(): File {
    if (!this.size) throw new Error('还没有录到声音。')
    const head = new Uint8Array(44)
    const view = new DataView(head.buffer)
    const word = (offset: number, value: number) => view.setUint16(offset, value, true)
    const size = (offset: number, value: number) => view.setUint32(offset, value, true)
    const tag = (offset: number, label: string) => head.set(new TextEncoder().encode(label), offset)
    tag(0, 'RIFF')
    size(4, 36 + this.size)
    tag(8, 'WAVEfmt ')
    size(16, 16)
    word(20, 1)
    word(22, 1)
    size(24, recordingRate)
    size(28, recordingRate * 2)
    word(32, 2)
    word(34, 16)
    tag(36, 'data')
    size(40, this.size)
    const parts = this.blocks.slice()
    if (this.size % blockBytes) parts[parts.length - 1] = parts.at(-1)!.subarray(0, this.size % blockBytes)
    const time = new Date()
    const stamp = [
      time.getFullYear(),
      time.getMonth() + 1,
      time.getDate(),
      time.getHours(),
      time.getMinutes(),
      time.getSeconds(),
    ]
      .map((n) => String(n).padStart(2, '0'))
      .join('')
    return new File([head, ...parts], '灵元录音-' + stamp + '.wav', { type: 'audio/wav' })
  }
  clear() {
    for (const block of this.blocks) block.fill(0)
    this.blocks = []
    this.size = 0
  }
}
