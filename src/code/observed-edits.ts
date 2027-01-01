import type { ChangePlan, Checkpoint, FileSnapshot } from './contracts'
import type { Observation } from './text-page'

/** A partially read version authorizes literal replacements only inside
 * the spans the tool returned. This is independent of diagnostic visibility.
 * Each instance belongs to a single prepared file, never a shared project. */
export class ObservedEdits {
  private readonly spans: Observation['spans']
  private readonly original: FileSnapshot
  constructor(read: Observation) {
    this.original = read.file
    this.spans = read.spans.map((s) => ({ ...s }))
  }

  replace(from: number, removed: number, inserted: number) {
    const index = this.spans.findIndex((s) => s.from <= from && from + removed <= s.to)
    if (index < 0 || !removed)
      throw Error('局部修改没有完整落在已读范围内。请先用 read_file 读取目标原文，再按行列修改。')
    // Since a replacement is contained in one span, it cannot consume
    // any unseen gap. The new literal belongs to the same visible span.
    const shift = inserted - removed
    this.spans[index].to += shift
    for (let i = index + 1; i < this.spans.length; i++) {
      this.spans[i].from += shift
      this.spans[i].to += shift
    }
  }

  confirmed(file: FileSnapshot, plan: ChangePlan, receipt: Checkpoint): Observation {
    const old = this.original
    const item = plan.files.find((v) => v.path === old.path)
    const verified =
      !receipt.pending &&
      !!plan.runId &&
      receipt.runId === plan.runId &&
      receipt.paths.includes(old.path) &&
      file.path === old.path &&
      !!file.version &&
      file.version !== old.version &&
      item?.previous === old.version &&
      item.before === old.text &&
      item.text === file.text
    return { file, spans: verified ? this.spans.filter((s) => s.from < s.to) : [] }
  }
}
