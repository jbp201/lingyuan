import type { ChatEntry, Thread } from '../../core/types'
import type { ToolArgs } from '../../engine/contracts'
import { canLookup } from '../lookup/schema'

const reviewTitle = '核对并运行本机模块用例'
export const localHint = '请回到原设备核对本机模块用例。'
export const caseAction = 'module_cases'
const description =
  '验证 JS/TS 命名导出用 module_cases，传 path、exportName 和 1–6 条 cases，每例 args 为参数数组，expect 为预期 JSON。每例新环境，精确对比，仅回状态。不自动重试。'
const json = { type: ['string', 'number', 'boolean', 'null', 'object', 'array'], items: {} }
const extra = {
  exportName: { type: 'string', minLength: 1, maxLength: 80 },
  cases: {
    type: 'array',
    minItems: 1,
    maxItems: 6,
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['args', 'expect'],
      properties: { args: { type: 'array', maxItems: 8, items: json }, expect: json },
    },
  },
}
export function offerCases(t: Thread, u: ChatEntry, windowTask = false) {
  return (
    canLookup(t, u, windowTask) &&
    u.mode === 'execute' &&
    t.workspace?.access !== 'read' &&
    !t.originNode &&
    !t.remoteSpace &&
    !t.needsShare &&
    !t.sourceUnavailable &&
    !u.contextForeign &&
    !u.consultOnly &&
    (!u.web || u.web === 'off')
  )
}
export function localReview(value?: { name?: string; summary?: string } | null) {
  return value?.name === 'run_project' && value.summary === reviewTitle
}
export const caseOverhead = description.length + JSON.stringify(extra).length + caseAction.length + 3

export function withCases(parameters: ToolArgs) {
  const properties = parameters.properties as ToolArgs
  const action = properties.action as ToolArgs
  return {
    ...parameters,
    properties: {
      ...properties,
      action: { ...action, enum: [...(action.enum as string[]), caseAction] },
      ...extra,
    },
  }
}
export { reviewTitle, description }
