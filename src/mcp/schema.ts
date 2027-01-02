import type { McpDefinition } from './wire'
import {
  caption,
  checkJson,
  fail,
  fieldName,
  record,
  safeChoice,
  unsafeName,
  type Fields,
} from './schema-guard'

type Kind = 'object' | 'array' | 'string' | 'boolean' | 'integer' | 'number'
type Rule = Fields & {
  type: Kind
  description?: string
  properties?: Record<string, Rule>
  required?: string[]
  items?: Rule
  enum?: unknown[]
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
  minProperties?: number
  maxProperties?: number
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
}

// Only these exact dialect identifiers are recognised as metadata. They
// never become outgoing links, schema references or network requests.
const dialect = /^https?:\/\/json-schema\.org\/(?:draft\/(?:2020-12|2019-09)|draft-07)\/schema#?$/
const common = new Set([
  'type',
  'title',
  'description',
  'examples',
  'default',
  '$comment',
  'deprecated',
  '$schema',
])
const scalar = ['enum', 'const']
const numeric = [...scalar, 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum']
const keywords: Record<Kind, string[]> = {
  object: ['properties', 'required', 'additionalProperties', 'minProperties', 'maxProperties'],
  array: ['items', 'minItems', 'maxItems'],
  string: [...scalar, 'minLength', 'maxLength'],
  integer: numeric,
  number: numeric,
  boolean: scalar,
}
const names = {
  object: '对象',
  array: '数组',
  string: '文字',
  integer: '整数',
  number: '数字',
  boolean: '布尔值',
}

function invalid(path: string, reason: string): never {
  return fail(path + '：' + reason + '。')
}

function scalarType(value: unknown): Kind | undefined {
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'string') return 'string'
}

function bounds(value: number, lo?: number, hi?: number) {
  return !((lo !== undefined && value < lo) || (hi !== undefined && value > hi))
}

/** Check the very same closed schema that is sent to the model. Do not
 * coerce, insert defaults, remove unknown arguments or alter user data. */
function match(rule: Rule, value: unknown, path: string): void {
  if (rule.enum && !rule.enum.includes(value)) invalid(path, '不在可选值中')
  const wrong = () => invalid(path, '需要' + names[rule.type])
  switch (rule.type) {
    case 'object': {
      if (!record(value)) return wrong()
      const props = rule.properties!
      for (const key of rule.required ?? [])
        if (!Object.hasOwn(value, key)) invalid(path + '.' + key, '缺少必填项')
      const keys = Object.keys(value)
      if (!bounds(keys.length, rule.minProperties, rule.maxProperties)) invalid(path, '字段数量不符合要求')
      for (const key of keys) {
        if (!Object.hasOwn(props, key)) invalid(path, '含未声明的字段')
        match(props[key], value[key], path + '.' + key)
      }
      return
    }
    case 'array':
      if (!Array.isArray(value)) return wrong()
      if (!bounds(value.length, rule.minItems, rule.maxItems)) invalid(path, '数组项目数不符合要求')
      value.forEach((item, i) => match(rule.items!, item, path + '[' + i + ']'))
      return
    case 'string':
      if (typeof value !== 'string') return wrong()
      // JSON Schema counts code points. The existing tool dispatcher also
      // limits UTF-16 units; require both so neither side's bound is bypassed.
      if (
        !bounds(Array.from(value).length, rule.minLength, rule.maxLength) ||
        !bounds(value.length, rule.minLength, rule.maxLength)
      )
        invalid(path, '文字长度不符合要求')
      return
    case 'boolean':
      if (typeof value !== 'boolean') wrong()
      return
    default:
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (rule.type === 'integer' && !Number.isSafeInteger(value))
      )
        return wrong()
      if (
        !bounds(value, rule.minimum, rule.maximum) ||
        (rule.exclusiveMinimum !== undefined && value <= rule.exclusiveMinimum) ||
        (rule.exclusiveMaximum !== undefined && value >= rule.exclusiveMaximum)
      )
        invalid(path, '数字超出允许范围')
  }
}

function compile(root: unknown): Rule {
  checkJson(root, true)
  let nodes = 0
  function read(source: unknown, path: string, level: number): Rule {
    if (!record(source)) invalid(path, '需要普通的参数定义')
    if (++nodes > 192 || level > 8) invalid(path, '字段过多或嵌套过深')
    const choice = Object.hasOwn(source, 'const') ? [source.const] : source.enum
    const type =
      source.type === undefined
        ? level === 0 || source.properties !== undefined
          ? 'object'
          : Array.isArray(choice)
            ? scalarType(choice[0])
            : undefined
        : source.type
    if (typeof type !== 'string' || !Object.hasOwn(keywords, type))
      invalid(path, '缺少明确类型或类型不受支持')
    const kind = type as Kind
    if (!level && kind !== 'object') invalid(path, '工具输入须为对象')
    for (const key of Object.keys(source)) {
      if (common.has(key) || keywords[kind].includes(key)) continue
      if (key === 'pattern' || key === 'patternProperties') invalid(path, '不支持正则条件')
      if (['anyOf', 'allOf', 'oneOf', 'not', 'if', 'then', 'else'].includes(key))
        invalid(path, '不支持组合或条件定义')
      if (key === 'format') invalid(path, '暂不支持此格式校验')
      if (['definitions', '$defs'].includes(key)) invalid(path, '暂不支持引用定义')
      invalid(path, '含无法在本机核对的约束')
    }
    if (
      source.$schema !== undefined &&
      (level !== 0 || typeof source.$schema !== 'string' || !dialect.test(source.$schema))
    )
      invalid(path, '不支持外部或未知的 Schema 方言')
    const rule: Rule = { type: kind }
    const hint = level ? caption(source.description, 72) : ''
    if (hint) rule.description = hint
    for (const key of keywords[kind]) {
      if (!/^(?:min|max|exclusive)/.test(key) || !Object.hasOwn(source, key)) continue
      const n = source[key]
      if (typeof n !== 'number' || (!numeric.includes(key) && (!Number.isSafeInteger(n) || n < 0)))
        invalid(path, '长度或数值边界无效')
      rule[key] = n
    }
    if (
      (rule.minLength ?? 0) > Math.min(rule.maxLength ?? Infinity, 6000) ||
      (rule.minItems ?? 0) > Math.min(rule.maxItems ?? Infinity, 3000)
    )
      invalid(path, '最小长度或数量无法满足')
    if (kind === 'object') {
      if (source.additionalProperties !== undefined && typeof source.additionalProperties !== 'boolean')
        invalid(path, '不支持动态键值定义')
      if (source.properties !== undefined && !record(source.properties)) invalid(path, '字段列表无效')
      const properties: Record<string, Rule> = {}
      for (const [key, child] of Object.entries(source.properties ?? {})) {
        fieldName(key)
        properties[key] = read(child, path + '.' + key, level + 1)
      }
      const required = source.required === undefined ? [] : source.required
      if (
        !Array.isArray(required) ||
        required.some((key) => typeof key !== 'string' || !Object.hasOwn(properties, key)) ||
        new Set(required).size !== required.length
      )
        invalid(path, '必填项重复或未声明')
      if (
        Math.max(required.length, rule.minProperties ?? 0) >
        Math.min(Object.keys(properties).length, rule.maxProperties ?? Infinity)
      )
        invalid(path, '字段数量无法满足')
      rule.properties = properties
      if (required.length) rule.required = [...required]
      // A permissive upstream default never grants new argument names.
      rule.additionalProperties = false
    } else if (kind === 'array') {
      if (!source.items) invalid(path, '数组需声明项目类型')
      rule.items = read(source.items, path + '[]', level + 1)
    } else if (kind === 'integer' || kind === 'number') {
      const low = Math.max(rule.minimum ?? -Infinity, rule.exclusiveMinimum ?? -Infinity)
      const high = Math.min(rule.maximum ?? Infinity, rule.exclusiveMaximum ?? Infinity)
      if (low > high || (low === high && (low === rule.exclusiveMinimum || high === rule.exclusiveMaximum)))
        invalid(path, '数值范围为空')
      if (
        kind === 'integer' &&
        Math.ceil(low) + (Number.isInteger(low) && low === rule.exclusiveMinimum ? 1 : 0) >
          Math.floor(high) - (Number.isInteger(high) && high === rule.exclusiveMaximum ? 1 : 0)
      )
        invalid(path, '范围内没有可用整数')
    }
    if (choice !== undefined) {
      if (
        !Array.isArray(choice) ||
        !choice.length ||
        choice.length > 256 ||
        new Set(choice).size !== choice.length ||
        (source.enum !== undefined && Object.hasOwn(source, 'const'))
      )
        invalid(path, '枚举无效或过多')
      for (const item of choice) {
        if (typeof item === 'string') safeChoice(item)
        match(rule, item, path)
      }
      rule.enum = [...choice]
    }
    return rule
  }
  const rule = read(root, '参数', 0)
  if (JSON.stringify(rule).length > 16000) fail('工具的参数说明过长，请选择更精简的工具。')
  return rule
}

function prepare(tool: McpDefinition) {
  if (!record(tool)) fail('MCP 工具定义无效。')
  const field = (key: string) => Object.getOwnPropertyDescriptor(tool, key)?.value as unknown
  const name = field('name')
  if (typeof name !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(name) || unsafeName(name))
    fail('MCP 工具名不受支持。')
  const parameters = compile(field('inputSchema'))
  const hint = caption(field('description'), 160) || caption(field('title'), 80)
  return {
    parameters,
    description: hint ? '外部工具用途（服务方提供）· ' + hint : '外部工具，按用户要求提供必要参数。',
  }
}

export function describeTool(tool: McpDefinition): {
  parameters: Record<string, unknown>
  description: string
} {
  return prepare(tool)
}
export function ensureArguments(tool: McpDefinition, args: Record<string, unknown>): void {
  const { parameters } = prepare(tool)
  checkJson(args, false)
  match(parameters, args, '参数')
}
