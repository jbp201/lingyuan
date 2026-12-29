import type { StationSnapshot } from '../engine'
import type { Stats } from './review-stats'

const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const amounts = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
export const numberText = (value?: number) => (value === undefined ? '—' : numbers.format(value))
export const timeText = (ms?: number) =>
  ms === undefined ? '—' : ms < 1000 ? numberText(ms) + ' ms' : (ms / 1000).toFixed(2) + ' 秒'
export function quotaUnit(site?: StationSnapshot) {
  return site &&
    site.currency !== 'TOKENS' &&
    site.currency &&
    Number.isFinite(site.quotaPerUnit) &&
    site.quotaPerUnit > 0 &&
    Number.isFinite(site.exchangeRate) &&
    site.exchangeRate > 0
    ? site.currency
    : '原始额度'
}
export function converted(site: StationSnapshot | undefined, quota: number | undefined) {
  if (quota === undefined) return
  const result =
    !site || quotaUnit(site) === '原始额度' ? quota : (quota * site.exchangeRate) / site.quotaPerUnit
  return Number.isFinite(result) ? result : undefined
}
export function payment(site: StationSnapshot | undefined, quota: number | undefined) {
  const amount = converted(site, quota)
  if (amount === undefined) return '—'
  const unit = quotaUnit(site)
  if (unit === '原始额度') return numberText(amount) + ' 额度'
  const prefix = unit === 'CNY' ? '¥' : unit === 'USD' ? '$' : unit + ' '
  const value = amounts.format(amount)
  return amount > 0 && amount < 1e-8 ? '< ' + prefix + '0.00000001' : prefix + value
}
export function cacheText(cache: Stats['cache']) {
  if (cache.share === undefined) return '—'
  const percentage = (cache.partial ? Math.floor : Math.round)(cache.share * 1000) / 10
  if (percentage === 0) return cache.partial ? '> 0%' : '< 0.1%'
  return (cache.partial ? '≥ ' : '') + numberText(percentage) + '%'
}
export function instant(ms: number) {
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}
