/** No URLs, source-evaluation requests, selectors, or arbitrary text entry. */
export const checkPageName = 'check_page'
export const channel = 'ly:check-page'
export const cancelChannel = 'ly:check-page-stop'
export const actions = [
  'fill',
  'click',
  'text',
  'visible',
  'hidden',
  'checked',
  'unchecked',
  'enabled',
  'disabled',
] as const
export type Action = (typeof actions)[number]
export type Step = { op: Action; id: string; value?: string }
export type Trial = {
  html: string
  dependencies: [string, string][]
  steps: Step[]
}
export type Job = { run: string; call: string; owner: string; manual: boolean; trial: Trial }
export const reasons = [
  'ok',
  'missing',
  'duplicate',
  'invisible',
  'unsupported',
  'mismatch',
  'unchanged',
  'runtime',
  'limit',
  'blocked',
  'timeout',
  'stopped',
  'unavailable',
] as const
export type Reason = (typeof reasons)[number]
export type Report = { code: Reason; done: number; errors: number }
export interface PageCheckBridge {
  stage(job: Job): string
  run(ticket: string): Promise<Report>
  stop(ticket: string): void
}
export const maxPage = 120_000
export const maxSteps = 10
export const denied = (code: Reason): Report => ({ code, done: 0, errors: 0 })
const own = (v: unknown, fields: string[]) =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((k) => fields.includes(k))

export function stepsFor(raw: unknown): Step[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > maxSteps)
    throw Error('网页复核需 2 至 10 步，先操作，再核对变化。')
  let acted = false
  const steps = raw.map((x): Step => {
    if (
      !own(x, ['op', 'id', 'value']) ||
      !actions.includes(x.op) ||
      typeof x.id !== 'string' ||
      !/^[\p{L}\p{N}_-]{1,64}$/u.test(x.id)
    )
      throw Error('请用页面中唯一的元素 id，不加 #，不能传入选择器或脚本。')
    const { op, id, value } = x
    if (op === 'fill' || op === 'click') acted = true
    if (op === 'fill') {
      if (typeof value !== 'string' || !/^(?:-?\d{1,4}(?:\.\d{1,3})?|A|B|demo|演示甲|演示乙)$/.test(value))
        throw Error('输入仅限短数字、A、B、demo、演示甲或演示乙。')
      return { op, id, value }
    }
    if (op === 'text') {
      if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 80 ||
        /[\p{Cc}\p{Cf}<>]|\d{7}|@|:\/\/|api[_-]?key|bearer\b|password|token\b|secret|密码|验证码|密钥/iu.test(
          value,
        )
      )
        throw Error('预期结果只写简短公开文字，不要提供网址、个人信息或凭据。')
      return { op, id, value: value.trim() }
    }
    if (value !== undefined) throw Error('只有 fill 和 text 步骤可以填写 value。')
    return { op, id }
  })
  const last = steps.at(-1)!
  if (!acted || last.op === 'fill' || last.op === 'click')
    throw Error('至少操作一次，以文字或状态核对结束。')
  return steps
}

export function validJob(job: Job) {
  try {
    const trial = job.trial
    if (
      !own(job, ['run', 'call', 'owner', 'manual', 'trial']) ||
      typeof job.manual !== 'boolean' ||
      typeof job.owner !== 'string' ||
      !/^(?:guest|account-\d+)$/.test(job.owner) ||
      ![job.run, job.call].every(
        (s) => typeof s === 'string' && s.length > 0 && s.length <= 240 && !/\p{C}/u.test(s),
      ) ||
      !own(trial, ['html', 'dependencies', 'steps']) ||
      typeof trial.html !== 'string' ||
      !trial.html.trim() ||
      !Array.isArray(trial.dependencies) ||
      trial.dependencies.length > 12
    )
      return false
    let size = trial.html.length
    const used = new Set<string>()
    for (const pair of trial.dependencies) {
      if (!Array.isArray(pair) || pair.length !== 2) return false
      const [name, body] = pair
      if (
        typeof name !== 'string' ||
        !name ||
        name.length > 256 ||
        /^[\\/]|[:\\?#\p{C}]/u.test(name) ||
        !/\.(?:m?js|css)$/i.test(name) ||
        used.has(name) ||
        typeof body !== 'string'
      )
        return false
      used.add(name)
      size += body.length
    }
    if (size > maxPage) return false
    stepsFor(trial.steps)
    return true
  } catch {
    return false
  }
}

export function verified(report: Report, length: number): Report {
  if (
    !report ||
    !reasons.includes(report.code) ||
    !Number.isInteger(report.done) ||
    report.done < 0 ||
    report.done > length ||
    !Number.isInteger(report.errors) ||
    report.errors < 0 ||
    report.errors > 99 ||
    (report.code === 'ok' && (report.done !== length || report.errors !== 0))
  )
    return denied('unavailable')
  return { code: report.code, done: report.done, errors: report.errors }
}
