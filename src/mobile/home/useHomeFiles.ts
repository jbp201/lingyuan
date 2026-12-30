import { useEffect, useRef, useState } from 'react'
import { toast, ui, useStoreStatus, useUI, warn } from '../../core/app'
import { asMaterial, loadAttachments, selected } from '../../core/material'
import type { Attachment } from '../../core/types'
import { isAndroid } from '../../platform'
import { currentPhoto, photoTarget, type PhotoTarget } from '../photo'

type Choice = {
  frame: PhotoTarget
  session: ReturnType<typeof useStoreStatus.getState>
  reading?: boolean
  adding?: Attachment
}

function current(choice: Choice) {
  // Edits to the question are independent from appending an attachment.
  // A new draft, even a blank one, has a different attachments array.
  return (
    choice.session === useStoreStatus.getState() && currentPhoto({ ...choice.frame, draft: ui().draft })
  )
}

export function useHomeFiles() {
  const input = useRef<HTMLInputElement>(null)
  const choice = useRef<Choice | undefined>(undefined)
  const [busy, wait] = useState(false)
  useEffect(() => {
    if (!isAndroid) return
    const field = input.current
    const cancel = () => {
      choice.current = undefined
    }
    const off = useUI.subscribe((s) => {
      const item = choice.current
      if (!item) return
      // Only this batch's own additions advance the original attachment list.
      if (item.adding && s.attachments.at(-1) === item.adding) item.frame.attachments = s.attachments
      if (!current(item)) cancel()
    })
    field?.addEventListener('cancel', cancel)
    window.addEventListener('lingyuan:scope-leave', cancel)
    window.addEventListener('lingyuan:sign-out', cancel)
    return () => {
      cancel()
      off()
      field?.removeEventListener('cancel', cancel)
      window.removeEventListener('lingyuan:scope-leave', cancel)
      window.removeEventListener('lingyuan:sign-out', cancel)
    }
  }, [])

  function pick() {
    const field = input.current
    if (!field || busy) return
    if (isAndroid) {
      const frame = photoTarget()
      if (!frame || frame.page !== 'home' || frame.thread) return
      choice.current = { frame, session: useStoreStatus.getState() }
    }
    field.value = ''
    field.click()
  }

  async function add(files: File[]) {
    const item = choice.current
    const valid = () => item && choice.current === item && current(item)
    if (!files.length || item?.reading || (isAndroid && !valid())) return
    if (item) item.reading = true
    wait(true)
    try {
      if (!isAndroid) return await loadAttachments(files)
      if (!item) return
      for (const file of files) {
        if (!valid()) return
        let clipped = false
        const material = await asMaterial(file, true, () => {
          clipped = true
        })
        if (!valid()) return
        item.adding = material
        selected(material)
        item.adding = undefined
        if (clipped && valid()) toast(file.name + ' 已截取前 12 万字')
      }
    } catch (error) {
      if (!isAndroid || valid()) warn(error)
    } finally {
      if (choice.current === item) choice.current = undefined
      wait(false)
    }
  }
  return { input, busy, pick, add }
}
