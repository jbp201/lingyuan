import type { GitReviewFile } from '../contracts'
import { planRestore, type Comparison, type RestoreBlock } from '../timeline'

/** Both the native index writer and the viewer apply exact offsets to the
 * reviewed index text. Never search for an occurrence of a context line. */
export function hunkDiff(file: GitReviewFile, blocks: RestoreBlock[]): Comparison {
  if (file.before === null || file.after === null || !blocks.length)
    throw Error('当前文件不支持按块处理，请重新核对。')
  return { current: file.before, source: file.after, whole: false, blocks }
}
export function pickedResult(file: GitReviewFile, blocks: RestoreBlock[], selected: ReadonlySet<number>) {
  const result = planRestore(file.path, hunkDiff(file, blocks), selected)
  if (result.change.text === file.before) throw Error('当前选择没有改变暂存内容，请调整改动块。')
  return result.preview
}
