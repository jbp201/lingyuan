import { PcmStream, rate, burst } from './codec'

export const audioAccept = '.wav,.mp3,.m4a,.aac,.mp4,.weba,.webm,.flac,.ogg,.opus,.mov'
export const mediaFile = (name: string) =>
  /\.(wav|mp3|m4a|aac|mp4|weba|webm|flac|ogg|opus|mov)$/i.test(name)
export const durationCeiling = 4 * 3600
const fileCeiling = 768 * 1024 * 1024
type Source = { seconds: number; audio: AsyncGenerator<Int16Array>; close: () => void }
export function validate(file: File) {
  if (!file.size || file.size > fileCeiling) throw Error('请选择有内容且不超过 768 MB 的录音。')
  if (!mediaFile(file.name) && !/^(?:audio|video)\//.test(file.type))
    throw Error('请选择音频或带音轨的视频文件。')
}
function supported(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > durationCeiling)
    throw Error('请输入有效录音，单份最长 4 小时。')
}

/** The recorder writes mono PCM16, already at the recognizer rate. Keep these
 * files seekable and read at most two seconds of audio per worker request. */
async function pcmFile(file: File, signal: AbortSignal): Promise<Source | undefined> {
  const view = new DataView(await file.slice(0, Math.min(1024 * 1024, file.size)).arrayBuffer())
  const tag = (at: number) =>
    String.fromCharCode(
      view.getUint8(at),
      view.getUint8(at + 1),
      view.getUint8(at + 2),
      view.getUint8(at + 3),
    )
  if (view.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return
  let ok = false
  for (let at = 12; at + 8 <= view.byteLength;) {
    const id = tag(at),
      length = view.getUint32(at + 4, true)
    const start = at + 8
    if (id === 'fmt ' && length >= 16 && start + 16 <= view.byteLength) {
      ok =
        view.getUint16(start, true) === 1 &&
        view.getUint16(start + 2, true) === 1 &&
        view.getUint32(start + 4, true) === rate &&
        view.getUint16(start + 14, true) === 16
    }
    if (id === 'data' && ok) {
      if (length % 2 || !length || start + length > file.size)
        throw Error('录音内容未写完。请保留原件，检查文件是否完整。')
      const seconds = length / (rate * 2)
      supported(seconds)
      async function* packets() {
        for (let i = 0; i < length; i += burst * 2) {
          signal.throwIfAborted()
          const bytes = await file.slice(start + i, start + Math.min(length, i + burst * 2)).arrayBuffer()
          yield new Int16Array(bytes)
        }
      }
      return { seconds, audio: packets(), close: () => {} }
    }
    at = start + length + (length % 2)
  }
}

function mono(buffer: AudioBuffer) {
  const count = Math.min(2, buffer.numberOfChannels)
  return Array.from({ length: count }, (_, i) => buffer.getChannelData(i))
}

async function segmented(file: File, signal: AbortSignal): Promise<Source> {
  const { AudioBufferSink, Input, ALL_FORMATS, BlobSource } = await import('mediabunny')
  signal.throwIfAborted()
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) throw Error('当前设备不支持这类音轨。')
    const offset = await input.getFirstTimestamp([track])
    const seconds =
      ((await input.getDurationFromMetadata([track])) ?? (await input.computeDuration([track]))) -
      Math.min(0, offset)
    supported(seconds)
    const sink = new AudioBufferSink(track)
    async function* packets() {
      const stream = new PcmStream()
      for await (const current of sink.buffers()) {
        signal.throwIfAborted()
        yield* stream.add(
          mono(current.buffer),
          current.buffer.sampleRate,
          current.timestamp - Math.min(0, offset),
        )
        if (stream.length > rate * durationCeiling) throw Error('音轨时长超出四小时。')
      }
      yield* stream.end()
    }
    return { seconds, audio: packets(), close: () => input.dispose() }
  } catch (e) {
    input.dispose()
    throw e
  }
}

async function nativeBuffer(file: File, signal: AbortSignal, seconds?: number): Promise<Source> {
  if (file.size > 72 * 1024 * 1024 || !seconds || !Number.isFinite(seconds) || seconds > 1200)
    throw Error('此格式未能分段读取。较长录音请用 WAV 或 MP3 文件，也可直接导入已有字幕。')
  const decoder = new OfflineAudioContext(1, 1, rate)
  const buffer = await decoder.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw Error('没有可解码的音轨。请检查文件格式，或选择 WAV、MP3。')
  })
  signal.throwIfAborted()
  const stream = new PcmStream()
  async function* packets() {
    yield* stream.add(mono(buffer), buffer.sampleRate, 0)
    yield* stream.end()
  }
  return { seconds: buffer.duration, audio: packets(), close: () => {} }
}
export async function openAudio(file: File, signal: AbortSignal, seconds?: number): Promise<Source> {
  validate(file)
  signal.throwIfAborted()
  const direct = await pcmFile(file, signal)
  if (direct) return direct
  try {
    return await segmented(file, signal)
  } catch (error) {
    signal.throwIfAborted()
    if (seconds && seconds > durationCeiling) throw error
    return nativeBuffer(file, signal, seconds)
  }
}
