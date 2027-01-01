export interface Counts {
  tests: number
  pass: number
  fail: number
  skipped?: number
}

export function consistent(value: Partial<Counts>): value is Counts {
  const { tests, pass, fail, skipped = 0 } = value
  return (
    tests !== undefined &&
    pass !== undefined &&
    fail !== undefined &&
    [tests, pass, fail, skipped].every((n) => Number.isSafeInteger(n) && n >= 0 && n < 10_000_000) &&
    pass + fail + skipped <= tests
  )
}

/** Only use a single, internally consistent summary. Multiple runners or
 * unrelated lines may be mixed in with lifecycle output. */
export function testCounts(output: string): Counts | undefined {
  const values: Partial<Counts> = {}
  for (const raw of output.split(/\r?\n/)) {
    if (raw.length > 640) continue
    const text = raw.replace(/\x1b\[[0-9;]*m/g, '').trim()
    const tap = /^(?:#|ℹ)\s+(tests|pass|fail|skipped)\s+(\d{1,7})$/u.exec(text)
    if (tap) {
      const field = tap[1] as keyof Counts
      if (values[field] !== undefined) return
      values[field] = Number(tap[2])
      continue
    }
    const summary = /^Tests:?\s+(.+?)(?:,\s*(\d{1,7}) total|\s*\((\d{1,7})\))$/i.exec(text)
    if (!summary) continue
    if (Object.keys(values).length) return
    values.tests = Number(summary[2] || summary[3])
    for (const part of summary[1].split(/\s*[,|]\s*/)) {
      const field = /^(\d{1,7}) (passed|failed|skipped|todo|pending)$/i.exec(part)
      if (!field) return
      const kind = field[2].toLowerCase()
      if (kind === 'todo' || kind === 'pending') continue
      const name = kind === 'passed' ? 'pass' : kind === 'failed' ? 'fail' : 'skipped'
      if (values[name] !== undefined) return
      values[name] = Number(field[1])
    }
    values.pass ??= 0
    values.fail ??= 0
  }
  if (consistent(values)) return values
}

export const testLabel = ({ tests, pass, fail, skipped }: Counts) =>
  '报告 ' + tests + ' 项 · 通过 ' + pass + ' · 失败 ' + fail + (skipped ? ' · 跳过 ' + skipped : '')
