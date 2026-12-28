import { useCallback, useEffect, useRef, useState } from 'react'
import type { Note } from '../core/types'
import { changeEvent, listStudioItems } from '../studio/library'
import type { StudioSummary } from '../studio/contract'
import { errorText } from '../studio/model'
import { availability, type CurrentIndex } from './freshness'
import { cards, sources, topics, type Evidence, type Topic } from './storage'

export interface Library {
  works: StudioSummary[]
  indexes: CurrentIndex[]
  topics: Topic[]
  cards: Evidence[]
}
const empty: Library = { works: [], indexes: [], topics: [], cards: [] }

export function useLibrary(scope: string, notes: readonly Note[]) {
  const [library, set] = useState<Library>(empty)
  const [loaded, ready] = useState(false)
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  const savedRequest = useRef(0)
  const reloadCards = useCallback(async () => {
    const generation = ++savedRequest.current
    const saved = await cards(scope)
    if (generation === savedRequest.current) set((old) => ({ ...old, cards: saved }))
  }, [scope])
  const reload = useCallback(async () => {
    const generation = ++request.current
    const cardGeneration = ++savedRequest.current
    try {
      const [entries, works, collections, evidence] = await Promise.all([
        sources(scope),
        listStudioItems(scope),
        topics(scope),
        cards(scope),
      ])
      if (request.current !== generation) return
      const indexes = await availability(scope, entries, notes, undefined, works)
      if (request.current === generation) {
        set((old) => ({
          indexes,
          works,
          topics: collections,
          cards: savedRequest.current === cardGeneration ? evidence : old.cards,
        }))
        setChecked(true)
      }
    } catch (err) {
      if (request.current === generation) {
        setChecked(false)
        setError(errorText(err))
      }
    } finally {
      if (request.current === generation) ready(true)
    }
  }, [scope, notes])

  useEffect(() => {
    void reload()
    let scheduled: ReturnType<typeof setTimeout> | undefined
    const changed = (e: Event) => {
      if ((e as CustomEvent).detail?.scope !== scope) return
      clearTimeout(scheduled)
      scheduled = setTimeout(() => void reload(), 150)
    }
    window.addEventListener(changeEvent, changed)
    return () => {
      request.current++
      clearTimeout(scheduled)
      window.removeEventListener(changeEvent, changed)
    }
  }, [reload])
  return { library, loaded, checked, error, setError, reload, reloadCards }
}
