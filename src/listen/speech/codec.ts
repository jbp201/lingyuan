export const rate = 16000
export const burst = rate * 2
export type Word = { word: string; start: number; end: number; conf: number }
export type FrameResult = { words: Word[]; text: string }
export type SpeechResponse =
  | { event: 'ready' }
  | { event: 'chunk'; sent: number; results: FrameResult[]; partial: string }
  | { event: 'progress'; label: string; step: number }
  | { event: 'error'; issue: string }
export type SpeechRequest = { action: 'init' } | { action: 'read'; samples: Int16Array } | { action: 'end' }

export function signed(sample: number) {
  return Math.max(-32768, Math.min(32767, Math.round(sample * 32768))) || 0
}

// Resample using absolute sample positions. Averaging source windows above
// 16 kHz avoids throwing away all but the first point in each word frame.
export class PcmStream {
  private buffer = new Int16Array(burst)
  private cursor = 0
  private position = 0
  private total = 0
  get length() {
    return this.total
  }
  *add(channels: Float32Array[], sampleRate: number, seconds: number): Generator<Int16Array> {
    if (!channels.length || !channels[0].length || sampleRate < 1000) return
    const first = Math.max(0, Math.round(seconds * rate))
    const count = channels[0].length
    const last = Math.round((seconds + count / sampleRate) * rate)
    const ratio = sampleRate / rate
    if (first - this.position > rate * 20)
      throw Error('音轨中有较长的时间空缺。可尝试导出为连续的 WAV 音频。')
    for (; this.position < last; this.position++) {
      const index = (this.position / rate - seconds) * sampleRate
      let val = 0
      if (this.position >= first) {
        const start = Math.max(0, Math.min(index, count - 1))
        const from = Math.floor(start)
        if (ratio <= 1.001) {
          const fraction = start - from
          const end = Math.min(from + 1, count - 1)
          for (const ch of channels) val += ch[from] * (1 - fraction) + ch[end] * fraction
        } else {
          const to = Math.min(start + ratio, count)
          for (const ch of channels) {
            let sum = 0
            for (let i = from; i < to; i++) sum += ch[i] * (Math.min(i + 1, to) - Math.max(i, start))
            val += sum / (to - start)
          }
        }
        val /= channels.length
      }
      this.buffer[this.cursor++] = signed(val)
      this.total++
      if (this.cursor === burst) {
        const input = this.buffer
        this.buffer = new Int16Array(burst)
        this.cursor = 0
        yield input
      }
    }
  }
  *end() {
    if (this.cursor) yield this.buffer.slice(0, this.cursor)
    this.cursor = 0
  }
}
