export type Pages = { from: number; to: number; phase: 'out' | 'back' | 'both'; tips: boolean }
export const pageLimit = 24
export const pageCount = ({ from, to, phase }: Pages) =>
  Math.max(0, to - from + 1) * (phase === 'both' ? 2 : 1)
