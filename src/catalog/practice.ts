import { decodePattern, type Pattern } from '../guides/forms/model'
import type { Skill } from '../core/types'

export type Practice = {
  version: number
  title: string
  sample: string
  checks: string[]
  quiz?: { prompt: string; choices: string[]; correct: number }
  template: Pattern
}

function quizOf(data: unknown): Practice['quiz'] {
  if (!data || typeof data !== 'object') return
  const { prompt, choices, correct } = data as Record<string, unknown>
  if (
    typeof prompt === 'string' &&
    prompt.trim() &&
    prompt.length <= 180 &&
    Array.isArray(choices) &&
    choices.length === 3 &&
    new Set(choices).size === choices.length &&
    choices.every((value) => typeof value === 'string' && value.trim() && value.length <= 160) &&
    typeof correct === 'number' &&
    Number.isInteger(correct) &&
    correct >= 0 &&
    correct < choices.length
  )
    return { prompt, choices, correct }
}

// Exercises stay in the signed catalog. Installing an extension never copies sample
// text, grading notes or shared template identifiers into a user's saved role.
export function practiceOf(skill: Required<Skill>, raw: unknown): Practice {
  const { title, sample, checks, template, quiz } = raw as Record<string, unknown>
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 80 ||
    typeof sample !== 'string' ||
    !sample.trim() ||
    sample.length > 3200 ||
    !Array.isArray(checks) ||
    !checks.length ||
    checks.length > 6 ||
    !checks.every((v) => typeof v === 'string' && v.trim() && v.length <= 360)
  )
    throw Error('练习材料不完整，请更新技能目录。')
  const item = decodePattern(template)
  return {
    title,
    sample,
    checks,
    quiz: quizOf(quiz),
    version: skill.version,
    template: {
      ...item,
      id: '',
      role: skill.id,
      roleName: skill.name,
      updated: 0,
      pinned: false,
    },
  }
}
