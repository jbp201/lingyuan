export type CardFace = {
  front: string
  back: string
  hint?: string
  source?: string
  quote?: string
  tags: string[]
}
export type StudyExportProps = {
  title: string
  rows: CardFace[]
  close: () => void
}
export type StudyImportProps = {
  existing: CardFace[]
  file?: File
  close: () => void
  choose: (title: string, cards: CardFace[]) => Promise<void>
}
export type Origin = { key: string; cue?: string }
export type CardDraft = CardFace & { origin?: Origin }
export type Grade = 'again' | 'hard' | 'good' | 'easy'
export type Score = {
  last?: Grade
  reviewed?: number
  due?: number
  interval: number
  dayStart?: number
  attempts: number
  misses: number
  streak: number
}
export type Card = CardDraft & {
  id: string
  pinned?: boolean
  paused?: boolean
  score: Score
}
export type Day = Record<Grade, number> & { day: string }
export type Answer = { id: string; grade?: Grade }
export type ActiveRound = { ids: string[]; config: PracticeConfig; answers?: Answer[] }
export type Deck = {
  id: string
  title: string
  created: number
  updated: number
  cards: Card[]
  log: Day[]
  resume?: ActiveRound
}
export type Index = Omit<Deck, 'cards' | 'log'> & {
  ids: string[]
  available: number
  due: number[]
  fresh: number
  log: Day[]
}
export type StudyClip = {
  text: string
  source?: string
  origin?: Origin
}
export type Request = {
  id: string
  deck?: string
  file?: File
  clips?: StudyClip[]
}
export type Drill = 'due' | 'mistakes' | 'browse' | 'stars'
export type Method = 'recall' | 'type' | 'choose'
export type PracticeConfig = {
  drill: Drill
  method: Method
  tag: string
  max: number
  reverse: boolean
  shuffle: boolean
}
