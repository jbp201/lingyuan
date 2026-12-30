import type { SourceFile } from '../../contracts'
import type { Request } from '../schema'
import { PythonIndex, type Answer } from './analysis'

export type Task =
  | { kind: 'add'; begin?: { query: Request; paths: string[]; mobile: boolean }; sources: SourceFile[] }
  | { kind: 'finish' }
export type Reply =
  | { kind: 'need'; paths: string[]; full: boolean; resolved: boolean }
  | { kind: 'result'; answer: Answer }
  | { kind: 'failure' }

let index: PythonIndex | undefined
self.onmessage = ({ data }: MessageEvent<Task>) => {
  let reply: Reply
  try {
    if (data.kind === 'add' && data.begin) {
      const { query, paths, mobile } = data.begin
      index = new PythonIndex(query, paths, mobile)
    }
    if (!index) throw Error()
    reply =
      data.kind === 'add'
        ? { kind: 'need', ...index.add(data.sources) }
        : { kind: 'result', answer: index.finish() }
  } catch {
    reply = { kind: 'failure' }
  }
  self.postMessage(reply)
}
