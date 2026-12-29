import type { Route, Thinking } from './contracts'

export const effortNames: Record<Thinking, string> = {
  auto: '跟随模型',
  off: '关闭思考',
  low: '轻量',
  medium: '中等',
  high: '深入',
  xhigh: '更深入',
  max: '最高',
}

export const deepRoute = (route: Route) =>
  route.kind === 'deepseek' || /(?:^|\/)deepseek(?:-|\/)/i.test(route.model)
export const modernClaude = (route: Route) =>
  /claude[-_](?:sonnet|opus|haiku)[-_](?:4[-.][6-9]|[5-9])/i.test(route.model)
const astra = (route: Route) => /(?:^|\/)gpt[-_.]?6(?:[.-]\d+)?[-_.]astra\b/i.test(route.model)
const optional: Thinking[] = ['auto', 'off', 'low', 'medium', 'high', 'max']
const gpt: Thinking[] = ['auto', 'low', 'medium', 'high', 'xhigh']

// Some gateways expose the same model on several protocols. Avoid promising
// a setting which is known not to work on the selected endpoint.
export function supportedEffort(route?: Route): Thinking[] {
  if (!route) return optional
  if (deepRoute(route)) return ['auto', 'off', 'low', 'high', 'max']
  if (astra(route)) return route.protocol === 'responses' ? [...gpt, 'max'] : gpt
  if (/(?:^|\/)gpt[-_.]?[56](?:[.-]\d+)?(?:-|$)/i.test(route.model))
    return ['auto', 'off', 'low', 'medium', 'high', 'xhigh']
  if (route.protocol === 'anthropic' && modernClaude(route))
    return ['auto', 'off', 'low', 'medium', 'high', 'xhigh', 'max']
  return optional
}

export function effectiveThinking(route: Route | undefined, wanted?: Thinking): Thinking {
  if (!wanted || wanted === 'auto') return 'auto'
  const supported = supportedEffort(route)
  if (supported.includes(wanted)) return wanted
  if (wanted === 'medium' && route && deepRoute(route)) return 'high'
  if (wanted === 'max' && supported.includes('xhigh')) return 'xhigh'
  if (wanted === 'xhigh') return 'high'
  return 'auto'
}
