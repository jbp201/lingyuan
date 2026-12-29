import { create } from 'zustand'
import { show } from '../core/app'

const key = 'ly.tour.1'
const restore = () => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      at: Number.isInteger(value.at) && value.at >= 0 && value.at < 6 ? Number(value.at) : 0,
      dismissed: value.dismissed === true,
      started: value.started === true,
    }
  } catch {
    return { at: 0, dismissed: false, started: false }
  }
}
export const useTour = create(restore)
export function openTour(replay = false) {
  const v = useTour.getState()
  saveTour(replay || v.dismissed ? 0 : v.at)
  show({ activeDialog: 'intro', sidebar: false })
}
export function saveTour(at: number, dismissed = false) {
  const value = { at, started: true, dismissed }
  useTour.setState(value)
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Preferences still work during this session. */
  }
}
export function dismissTour() {
  saveTour(0, true)
}
