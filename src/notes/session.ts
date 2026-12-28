import { useEffect, useRef, useState } from 'react'
import { data, saveLocal, scope, safeError } from '../core/app'
import type { Note, NoteSnapshot } from '../core/types'
import { writeNote } from './library'

type SaveState = 'clean' | 'changed' | 'writing' | 'error'
export function useNote(initial: Note) {
  const [state, render] = useState<SaveState>('clean')
  const [draft, paint] = useState(initial)
  const [error, issue] = useState('')
  const key = useRef(scope()).current
  const value = useRef(initial)
  const known = useRef<Note | undefined>(data().notes.find((n) => n.id === initial.id))
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const session = useRef({
    dirty: false,
    checkpoint: true,
    version: 0,
    live: true,
    removed: false,
    active: true,
  }).current
  const current = () => session.active && scope() === key && !session.removed

  // Publish synchronously before awaiting the encrypted transaction. A navigation or
  // scope switch can unmount the editor while IndexedDB is still committing.
  async function save() {
    if (!current()) return
    clearTimeout(timer.current)
    const revision = session.version
    const complete = () => session.live && current() && revision === session.version
    try {
      if (session.dirty) {
        session.dirty = false
        const next = value.current
        if (known.current || next.title.trim() || next.content.trim()) {
          const stored = writeNote(next, known.current, session.checkpoint)
          session.checkpoint = false
          known.current = stored
          value.current = { ...stored, title: next.title, tags: next.tags }
          if (complete()) paint(value.current)
        }
      }
      if (complete()) render('writing')
      await saveLocal()
      if (complete()) {
        render('clean')
        issue('')
      }
      return current() ? known.current : undefined
    } catch (e) {
      if (complete()) {
        issue('自动保存遇到问题。' + safeError(e))
        render('error')
      }
      throw e
    }
  }
  function edit(patch: Partial<Note>) {
    if (!current()) return
    value.current = { ...value.current, ...patch }
    session.dirty = true
    session.version++
    paint(value.current)
    render('changed')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save().catch(() => {}), 650)
  }
  async function restore(old: NoteSnapshot) {
    await save()
    if (!current()) return
    session.checkpoint = true
    edit({
      title: old.title,
      content: old.content,
      tags: old.tags,
      project: data().projects.some((p) => p.id === old.project) ? old.project : undefined,
    })
    await save()
  }
  function discard() {
    clearTimeout(timer.current)
    session.removed = true
    session.dirty = false
    return known.current
  }
  useEffect(() => {
    session.live = true
    const onHide = () => {
      if (session.dirty) void save().catch(() => {})
    }
    const hide = () => {
      if (document.hidden) onHide()
    }
    const leave = () => {
      onHide()
      session.active = false
    }
    const flush = (e: Event) =>
      (e as CustomEvent<{ waitUntil: (p: Promise<unknown>) => void }>).detail.waitUntil(save())
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('lingyuan:flush', flush)
    window.addEventListener('lingyuan:scope-leave', leave)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('lingyuan:flush', flush)
      window.removeEventListener('lingyuan:scope-leave', leave)
      session.live = false
      clearTimeout(timer.current)
      onHide()
    }
  }, [])
  return {
    draft,
    state,
    error,
    save,
    edit,
    discard,
    restore,
    checkpoint: () => {
      session.checkpoint = true
    },
  }
}
