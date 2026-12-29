import type { Brief, Format } from '../brief'
import { formats } from '../brief'

export const parts = {
  topic: ['任务目标', 210],
  audience: ['使用场景', 100],
  focus: ['材料与重点', 430],
  constraints: ['交付要求', 220],
} as const
export type Part = keyof typeof parts
export const labels = Object.keys(parts) as Part[]
export const controlNames = {
  text: '短文字',
  paragraph: '长文字',
  date: '日期',
  number: '数字',
  choice: '单选',
} as const
export type FieldKind = keyof typeof controlNames
export type Slot = { name: string; kind: FieldKind; choices: string[]; optional: boolean }
export type Pattern = {
  id: string
  title: string
  role: string
  roleName: string
  form: Brief
  fields: Slot[]
  updated: number
  pinned?: boolean
}
const named = /\{\{([^{}\n\r]*)\}\}/gu
const good = /^[\p{L}\p{M}\p{N} _·（）()\-]{1,24}$/u
export const labelOf = (name: string) => '{{' + name + '}}'
export const fresh = (
  name: string,
  kind: FieldKind = 'text',
  choices: string[] = [],
  optional = false,
): Slot => ({ name, kind, choices, optional })
export const slotNames = (form: Brief) => [
  ...new Set(labels.flatMap((key) => Array.from(form[key].matchAll(named), (token) => token[1].trim()))),
]
export const synced = (form: Brief, existing: Slot[]) =>
  slotNames(form).map((name) => existing.find((k) => k.name === name) || fresh(name))
export function compactOptions(options: string[]) {
  return [...new Set(options.map((v) => v.trim()).filter(Boolean))]
}

export function inspect(pattern: Pattern) {
  const { form, fields } = pattern
  if (!pattern.title.trim() || pattern.title.length > 56) return '请填写 56 字以内的模板名称。'
  if (!form.topic.trim()) return '请写下任务目标，也可以先插入一个填空。'
  const names = slotNames(form)
  if (names.length > 12) return '每个模板最多设置 12 项填空。重复出现的同名填空只算一项。'
  if (names.some((x) => !good.test(x)))
    return '填空名限 1 到 24 个字，请使用文字、数字、空格、括号或短横线。'
  for (const key of labels) {
    const val = form[key]
    if (val.length > parts[key][1]) return parts[key][0] + '超过 ' + parts[key][1] + ' 字。'
    if (/\{\{|\}\}/.test(val.replace(named, ''))) return parts[key][0] + '有未配对的双花括号。'
  }
  if (fields.length !== names.length || fields.some((e, i) => e.name !== names[i]))
    return '请核对模板中的填空名称和顺序。'
  for (const field of fields) {
    if (field.kind === 'choice') {
      const values = compactOptions(field.choices)
      if (values.length < 2 || values.length > 14 || values.some((v) => v.length > 68))
        return '请为「' + field.name + '」设置 2 到 14 个不同选项，单项不超过 68 字。'
    }
  }
  if (
    !form.spec.length ||
    form.spec.length > 3 ||
    form.spec.some((f) => !formats.includes(f)) ||
    new Set(form.spec).size !== form.spec.length
  )
    return '请选 1 到 3 种不同的交付内容。'
  return ''
}

export function formatAnswers(pattern: Pattern, values: Map<string, string>) {
  const form = { ...pattern.form }
  const problem = inspect(pattern)
  if (problem) return { form, problem }
  const answers = new Map<string, string>()
  const issues: string[] = []
  for (const item of pattern.fields) {
    const answer = values.get(item.name)?.trim() || ''
    if (!answer && !item.optional) issues.push('请填写「' + item.name + '」。')
    if (answer && item.kind === 'choice' && !item.choices.includes(answer))
      issues.push('请重新选择「' + item.name + '」。')
    if (answer && item.kind === 'number' && !/^[+\-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(answer))
      issues.push('「' + item.name + '」需要填写数字。')
    if (answer && item.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(answer))
      issues.push('请选择完整日期。')
    answers.set(item.name, answer || (item.optional ? '待确认' : '【' + item.name + '】'))
  }
  for (const key of labels) {
    form[key] = form[key].replace(named, (_, name: string) => answers.get(name.trim()) || '')
    if (form[key].length > parts[key][1])
      issues.push(
        parts[key][0] + '多出 ' + (form[key].length - parts[key][1]) + ' 个字符，请精简填写内容。',
      )
  }
  return { form, problem: issues[0] || '' }
}
export function normalized(pattern: Pattern) {
  return {
    ...pattern,
    title: pattern.title.trim(),
    fields: pattern.fields.map((v) => ({
      ...v,
      choices: v.kind === 'choice' ? compactOptions(v.choices) : [],
    })),
  }
}
function error(): never {
  throw Error('模板格式无法识别，请核对导出文件。')
}
function bag(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return error()
  return value as Record<string, unknown>
}
function str(value: unknown, limit = 240) {
  if (typeof value !== 'string' || value.length > limit) return error()
  return value
}
function many<T>(value: unknown, max: number, decode: (r: unknown) => T) {
  if (!Array.isArray(value) || value.length > max) return error()
  return value.map(decode)
}
/** The same small textual format is used by the encrypted vault and the shareable file.
 * Never deserialize application actions, model IDs, files, auth or executable content. */
export function decodePattern(source: unknown, sanitize: (v: string) => string = (v) => v): Pattern {
  const raw = bag(source)
  const f = bag(raw.form)
  const form: Brief = {
    topic: sanitize(str(f.topic, 210)),
    audience: sanitize(str(f.audience, 100)),
    focus: sanitize(str(f.focus, 430)),
    constraints: sanitize(str(f.constraints, 220)),
    spec: many(f.spec, 3, (v) => str(v, 24) as Format),
    check: f.check === true,
  }
  const fields = many(raw.fields, 12, (v) => {
    const x = bag(v)
    const kind = str(x.kind, 15) as FieldKind
    if (!Object.hasOwn(controlNames, kind)) return error()
    return fresh(
      sanitize(str(x.name, 24)),
      kind,
      many(x.choices, 14, (y) => sanitize(str(y, 68))),
      x.optional === true,
    )
  })
  const item = normalized({
    id: str(raw.id ?? '', 100),
    title: sanitize(str(raw.title, 56)),
    updated: typeof raw.updated === 'number' && Number.isFinite(raw.updated) ? raw.updated : 0,
    pinned: raw.pinned === true,
    role: str(raw.role ?? '', 110),
    roleName: sanitize(str(raw.roleName, 100)),
    form,
    fields,
  })
  const problem = inspect(item)
  if (problem) throw Error(problem)
  return item
}
export function exportPattern(item: Pattern, builtin: boolean) {
  const { title, form, fields, roleName, role } = normalized(item)
  return JSON.stringify(
    {
      format: 'lingyuan.task-form',
      version: 1,
      template: { title, form, fields, roleName, role: builtin ? role : '' },
    },
    null,
    2,
  )
}
export function unpackPattern(json: string) {
  let parsed
  try {
    parsed = bag(JSON.parse(json.replace(/^\uFEFF/, '')))
  } catch {
    return error()
  }
  if (parsed.format !== 'lingyuan.task-form' || parsed.version !== 1) return error()
  return decodePattern(parsed.template)
}
