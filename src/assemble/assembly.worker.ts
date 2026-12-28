import { read, write, outputProblem, type Progress, type ReadTask, type WriteTask } from './engine'

const step = (progress: Progress) => self.postMessage({ progress })
self.onmessage = async ({ data }: MessageEvent<ReadTask | WriteTask>) => {
  try {
    if (data.kind === 'read') self.postMessage({ value: await read(data, step) })
    else {
      const value = await write(data, step)
      self.postMessage({ value }, { transfer: [value.buffer] })
    }
  } catch (error) {
    self.postMessage({ error: outputProblem(error) })
  }
}
