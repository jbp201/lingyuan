import { cardNumber } from './model'
import type { Output } from './compose'

export interface Timing {
  seconds: number[]
  notes: boolean
  appendix: boolean
}

export const duration = (seconds: number) => {
  if (!Number.isSafeInteger(seconds) || seconds < 0) return '—'
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export function evenly(output: Output): number[] {
  const target = output.deck.goalSeconds ?? 0
  return Array.from(
    { length: output.main },
    (_, i) => Math.floor(target / output.main) + (i < target % output.main ? 1 : 0),
  )
}
export function scriptRows(output: Output, timing: Timing) {
  let elapsed = 0
  return output.deck.slides.slice(0, timing.appendix ? undefined : output.main).map((slide, index) => {
    const card = output.groups.find((group) => group.start <= index && index <= group.end)
    const backup = index >= output.main
    const seconds = backup ? 0 : timing.seconds[index]
    const from = elapsed
    elapsed += seconds
    return {
      title: slide.title,
      number: index + 1,
      backup,
      from,
      seconds,
      until: elapsed,
      source: card
        ? cardNumber(card.card) + ' · ' + card.location
        : index === 0
          ? '封面'
          : slide.source || '答辩备查',
      notes: timing.notes ? slide.notes : '',
    }
  })
}
export function validTiming(output: Output, plan: Timing) {
  return (
    plan.seconds.length === output.main &&
    plan.seconds.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 10800)
  )
}
