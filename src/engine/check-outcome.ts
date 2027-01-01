import type { Feedback } from './wire'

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

// Project scripts can print arbitrary text. The fallback for an older tool group
// must never carry raw diagnostics, host paths, scripts, approval notes or keys.
// A result belongs only to the files at that point in the history.
export function compactCheck(args: string, reply: Feedback) {
  try {
    const request = JSON.parse(args)
    const result = JSON.parse(reply.text)
    if (
      request?.action !== 'npm_run' ||
      typeof request.script !== 'string' ||
      !/^[a-z][\w:.-]{0,62}$/i.test(request.script) ||
      /(?:^|[_.:-])(?:sk-|nap_|secret|passwd|password|key|token|ghp_|github_pat_)/i.test(request.script) ||
      request.script !== result?.name ||
      reply.summary !==
        'run_project · ' + (reply.ok ? 'success' : 'error') + ' · npm run ' + request.script ||
      !['test', 'types', 'lint', 'build'].includes(result.kind) ||
      !['finished', 'failed', 'timeout', 'cancelled'].includes(result.status) ||
      'output' in result ||
      (result.exitCode !== null && !Number.isSafeInteger(result.exitCode)) ||
      reply.ok !== (result.status === 'finished' && result.exitCode === 0)
    )
      return
    const counts = result.reported
    return {
      tool: 'run_project',
      task: request.script,
      kind: result.kind,
      status: result.status,
      exitCode: result.exitCode,
      ...(result.kind === 'test' && counts && consistent(counts)
        ? {
            reported: {
              tests: counts.tests,
              pass: counts.pass,
              fail: counts.fail,
              ...(counts.skipped !== undefined ? { skipped: counts.skipped } : {}),
            },
          }
        : {}),
    }
  } catch {
    return
  }
}
