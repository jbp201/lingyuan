/** Times are integer milliseconds. Audio stays outside the transcript. */
export type Cue = {
  id: string
  start: number
  end: number
  text: string
  speaker?: string
  score?: number
  verified?: boolean
  pinned?: boolean
  note?: string
  mark?: 'decision' | 'action' | 'question'
  owner?: string
  due?: string
}

export type Transcript = {
  id: string
  title: string
  mediaName?: string
  duration: number
  created: number
  updated: number
  cues: Cue[]
}

export const transcriptLimits = {
  duration: 12 * 60 * 60 * 1000,
  cues: 10000,
  characters: 3000000,
  text: 6000,
  note: 1000,
  speaker: 120,
  owner: 160,
  due: 160,
  title: 240,
  mediaName: 512,
  bytes: 24 * 1024 * 1024,
} as const

/** Uses the same UTF-16 units as textarea.maxLength. */
export const cueCharacters = (cue: Cue) =>
  cue.text.length +
  (cue.note?.length ?? 0) +
  (cue.speaker?.length ?? 0) +
  (cue.owner?.length ?? 0) +
  (cue.due?.length ?? 0)

export const transcriptCharacters = (value: Transcript) =>
  value.cues.reduce((total, cue) => total + cueCharacters(cue), 0)
