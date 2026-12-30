import type { Skill } from '../core/types'

export const smart: Skill = {
  id: '_ly_auto-match',
  name: '按任务选技能',
  group: '灵元',
  icon: 'search',
  accent: 'teal',
  description: '根据当前要求匹配内置和精选技能。需要第二种方法时，可能增加一次模型请求。',
  system: '遵守当前任务的范围。没有适合的专业方法时正常回答。',
  examples: [],
}
export const smartCommand = '匹配'
export type Method = Pick<Skill, 'id' | 'name' | 'description' | 'system' | 'group' | 'version'> & {
  origin: 'builtin' | 'catalog'
}
