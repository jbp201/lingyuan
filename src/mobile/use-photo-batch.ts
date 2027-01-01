import { useEffect, useRef, useState } from 'react'
import { go, id, newChat, safeError, scope, show, threadById, toast, ui, useUI } from '../core/app'
import { copyText } from '../core/clipboard'
import type { Attachment } from '../core/types'
import { capturePhoto, closePhoto, currentPhoto, usePhoto, type Frame } from './photo'
import {
  maxPhotos,
  picture,
  pictureMaterials,
  photoText,
  readPicture,
  scanPicture,
  textMaterial,
  type Picture,
} from './photo-images'

type Progress = { label: string; at: number; total: number }
type Task = (signal: AbortSignal, step: (index: number) => void) => Promise<void>
type Question = { title: string; detail: string; action: string; proceed: () => void }

export function usePhotoBatch(frame: Frame) {
  const [photos, setPhotos] = useState<Picture[]>([])
  const [current, select] = useState('')
  const [review, setReview] = useState(false)
  const [problem, fail] = useState(frame.issue)
  const [busy, progress] = useState<Progress>()
  const [question, ask] = useState<Question>()
  const [copied, markCopied] = useState<string>()
  const [removed, undo] = useState<{ photo: Picture; at: number }>()
  const job = useRef<AbortController | null>(null)
  const chosen = photos.filter((photo) => photo.selected)
  const list = review ? chosen : photos
  const photo: Picture | undefined = list.find((item) => item.id === current) ?? list[0]
  const index = photo ? list.indexOf(photo) : -1
  const fresh =
    frame.fresh || !['thread', 'home'].includes(frame.page) || !!threadById(frame.thread)?.origin
  const existing = fresh ? [] : frame.attachments
  const next = chosen
    .slice(index + 1)
    .concat(chosen.slice(0, index))
    .find((item) => !item.checked)
  const pending = chosen.filter((item) => item.words === undefined)
  const isHere = () => usePhoto.getState().frame === frame && currentPhoto(frame)

  function update(page: Picture, patch: Partial<Picture>) {
    setPhotos((old) => old.map((p) => (p.id === page.id ? { ...p, ...patch } : p)))
  }

  function stop() {
    job.current?.abort()
    job.current = null
    progress(undefined)
  }

  async function run(label: string, total: number, task: Task) {
    if (job.current || !isHere()) return
    const op = new AbortController()
    job.current = op
    fail(undefined)
    undo(undefined)
    const step = (i: number) => {
      op.signal.throwIfAborted()
      progress({ label, at: i + 1, total })
    }
    step(0)
    try {
      await task(op.signal, step)
    } catch (err) {
      if (!op.signal.aborted && isHere()) fail(safeError(err))
    } finally {
      if (job.current === op) {
        job.current = null
        if (isHere()) progress(undefined)
      }
    }
  }

  function add(files: File[], replace = false, camera = false) {
    if (!files.length || !isHere()) return
    const left = maxPhotos - photos.length
    if (!replace && files.length > left) {
      fail(
        '每批最多 ' +
          maxPhotos +
          ' 张。本次没有添加，请' +
          (left ? '最多再选 ' + left + ' 张。' : '先移除部分照片。'),
      )
      return
    }
    void run('准备照片', files.length, async (signal, step) => {
      const errors = new Map<string, number[]>()
      let first = true
      for (const [i, file] of files.entries()) {
        step(i)
        try {
          const item = await picture(file, signal)
          if (camera) item.captured = true
          signal.throwIfAborted()
          if (!isHere()) return
          if (replace && photo) {
            setPhotos((old) => old.map((p) => (p.id === photo.id ? { ...item, selected: p.selected } : p)))
            select(item.id)
            return
          }
          setPhotos((old) => [...old, item])
          if (first) select(item.id)
          first = false
        } catch (error) {
          signal.throwIfAborted()
          if (files.length === 1) throw error
          const reason = safeError(error)
          const indices = errors.get(reason) ?? []
          indices.push(i + 1)
          errors.set(reason, indices)
        }
      }
      if (errors.size)
        fail(
          Array.from(
            errors,
            ([reason, positions]) => '第 ' + positions.join('、') + ' 张没有加入。' + reason,
          ).join(' '),
        )
    })
  }

  useEffect(() => {
    if (!isHere()) {
      if (usePhoto.getState().frame === frame) closePhoto()
      return
    }
    const abort = () => job.current?.abort()
    const unsubscribe = useUI.subscribe(() => {
      if (usePhoto.getState().frame === frame && !currentPhoto(frame)) {
        abort()
        closePhoto()
      }
    })
    window.addEventListener('lingyuan:scope-leave', abort)
    let mounted = true
    queueMicrotask(() => {
      if (mounted && isHere()) add(frame.takeFiles(), false, frame.camera)
    })
    return () => {
      mounted = false
      unsubscribe()
      window.removeEventListener('lingyuan:scope-leave', abort)
      abort()
      job.current = null
    }
  }, [frame])

  function shoot(replace = false) {
    const take = () =>
      void run('准备拍照', 1, async (signal) => {
        const file = await capturePhoto()
        signal.throwIfAborted()
        if (!file || !isHere()) return
        const item = await picture(file, signal)
        item.captured = true
        signal.throwIfAborted()
        if (!isHere()) return
        if (replace && photo)
          setPhotos((old) => old.map((p) => (p.id === photo.id ? { ...item, selected: p.selected } : p)))
        else setPhotos((old) => [...old, item])
        select(item.id)
      })
    if (!replace && photos.length >= maxPhotos)
      return fail('每批最多 ' + maxPhotos + ' 张，请先移除部分照片。')
    if (replace && photo?.words)
      ask({
        title: '重拍这张照片？',
        detail: '确认拍下新照片后，这一张和它的识别文字会被替换。',
        action: '重拍',
        proceed: take,
      })
    else take()
  }

  function rotate() {
    if (!photo) return
    void run('旋转照片', 1, async (signal) => {
      const item = await picture(photo.source, signal, (photo.rotation + 1) % 4)
      signal.throwIfAborted()
      if (isHere())
        update(photo, { ...item, id: photo.id, selected: photo.selected, checked: false, issue: undefined })
    })
  }

  function applyRegion(original: Picture, result: Picture, only: boolean) {
    if (!isHere() || job.current || photo?.id !== original.id) return
    // Replace, never merge. The former bitmap, thumbnail, OCR text and edit
    // flags cannot survive into a later recognition, attachment or scan.
    setPhotos((old) =>
      old.map((item) =>
        item.id === original.id
          ? { ...result, captured: item.captured, selected: only || item.selected }
          : only
            ? { ...item, selected: false }
            : item,
      ),
    )
    markCopied(undefined)
    undo(undefined)
    select(result.id)
    fail(undefined)
  }

  function move(delta: number) {
    if (index + delta < 0 || index + delta >= photos.length || !photo) return
    undo(undefined)
    const result = photos.slice()
    result.splice(index, 1)
    result.splice(index + delta, 0, photo)
    setPhotos(result)
    select(photo.id)
  }

  function remove() {
    if (!photo || photos.length < 2) return
    undo({ photo, at: index })
    setPhotos(photos.filter((item) => item !== photo))
    select((photos[index + 1] ?? photos[index - 1]).id)
    fail(undefined)
  }

  function restore() {
    if (!removed) return
    const result = photos.slice()
    result.splice(removed.at, 0, removed.photo)
    setPhotos(result)
    select(removed.photo.id)
    undo(undefined)
  }

  function toggle() {
    if (!photo) return
    if (review && chosen.length === 1) return
    update(photo, { selected: !photo.selected, checked: false })
    if (review) select((list[index + 1] ?? list[index - 1]).id)
    fail(undefined)
  }

  function toggleAll() {
    const selectAll = chosen.length !== photos.length
    setPhotos((items) => items.map((item) => ({ ...item, selected: selectAll, checked: false })))
    fail(undefined)
  }

  function recognize(retry = false) {
    if (!chosen.length) return
    const queue = retry && photo ? [photo] : pending
    const first = (retry && photo) || chosen.find((item) => !item.checked) || chosen[0]
    const begin = () => {
      setReview(true)
      select(first.id)
      fail(undefined)
      if (!queue.length) return
      void run('本机识字', queue.length, async (signal, step) => {
        for (const [i, item] of queue.entries()) {
          step(i)
          select(item.id)
          try {
            const words = await readPicture(item, signal)
            signal.throwIfAborted()
            if (!isHere()) return
            update(item, { words, checked: false, edited: false, issue: undefined })
          } catch (err) {
            signal.throwIfAborted()
            if (!isHere()) return
            update(item, { issue: safeError(err) })
          }
        }
        select(first.id)
      })
    }
    if (retry && photo?.words)
      ask({
        title: '重新识别这张照片？',
        detail: '识别成功后会替换本张文字。失败或停止时保留现有文字。',
        action: '重新识别',
        proceed: begin,
      })
    else begin()
  }

  function limit(count: number) {
    if (existing.some((a) => a.analysis)) return '本机分析表需要单独提交，请先移除分析表或另开对话。'
    if (existing.length >= 10) return '草稿已有 10 份材料，请先移除部分附件再添加。'
    if (existing.length + count > 10)
      return existing.length
        ? '已有 ' + existing.length + ' 份材料，最多再选 ' + (10 - existing.length) + ' 张图。'
        : '一份草稿最多加 10 张图。所选照片仍可一起识字或扫描。'
  }

  function checkSlots(count: number) {
    if (!isHere()) throw Error('对话已切换，请重新选择图片。')
    if (!fresh && frame.page === 'thread' && !threadById(frame.thread)) throw Error('对话已不存在。')
    const reason = limit(count)
    if (reason) throw Error(reason)
  }

  function commit(items: Attachment[]) {
    if (!items.length || !isHere()) return
    checkSlots(items.length)
    // Only one update after the whole selection is ready. Never leave a partial batch in a draft.
    const attachments = [...existing, ...items]
    closePhoto()
    if (fresh) newChat('', { attachments })
    else {
      show({ attachments })
      requestAnimationFrame(() => {
        if (scope() === frame.owner && ui().attachments === attachments)
          document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()
      })
    }
    toast(
      items[0].image
        ? '已加入 ' + items.length + ' 张图片，确认后再发送。'
        : '已加入核对文字，这批照片没有附带。',
    )
  }

  function finishImages(scan: boolean) {
    if (!chosen.length) return
    const send = () =>
      void run(scan ? '准备扫描页' : '准备草稿图片', chosen.length, async (signal, step) => {
        if (scan) {
          const files: File[] = []
          for (const [i, item] of chosen.entries()) {
            step(i)
            files.push(await scanPicture(item, i, signal))
          }
          signal.throwIfAborted()
          if (!isHere()) return
          closePhoto()
          go('scan', { scanRequest: { id: id(), files, fresh: true } })
        } else {
          checkSlots(chosen.length)
          const material = await pictureMaterials(chosen, existing, signal, step)
          signal.throwIfAborted()
          commit(material)
        }
      })
    if (photos.some((item) => item.edited))
      ask({
        title: scan ? '只将照片转到扫描台？' : '只将照片加入草稿？',
        detail: '校对过的文字不会保留。如需文字，请先返回核对并复制。',
        action: '只用照片',
        proceed: send,
      })
    else send()
  }

  function finishReview() {
    if (!photo?.words?.trim() || !isHere()) return
    if (next) {
      update(photo, { checked: true })
      select(next.id)
      fail(undefined)
      return
    }
    try {
      commit([textMaterial(chosen)])
    } catch (error) {
      fail(safeError(error))
    }
  }

  function edit(words: string) {
    if (!photo) return
    update(photo, { words, checked: false, edited: true, issue: undefined })
    markCopied(undefined)
    fail(undefined)
  }

  const copyAll = chosen.length > 1 && !next && chosen.every((item) => item.words?.trim())
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => markCopied(undefined), 1700)
    return () => window.clearTimeout(timer)
  }, [copied])

  async function copy() {
    if (!photo?.words?.trim() || !isHere()) return
    try {
      await copyText(copyAll ? photoText(chosen) : photo.words)
      if (isHere()) markCopied(photo.id)
    } catch (error) {
      if (isHere()) fail(safeError(error))
    }
  }

  function back() {
    const active = document.activeElement
    if (
      review &&
      active instanceof HTMLTextAreaElement &&
      document.documentElement.hasAttribute('data-ly-ime')
    ) {
      active.blur()
      return
    }
    if (busy) {
      stop()
      return
    }
    if (review) {
      setReview(false)
      fail(undefined)
      return
    }
    const singleShot = photos.length === 1 && photo?.captured
    if (singleShot || photos.length > 1 || photos.some((item) => item.edited))
      ask({
        title: singleShot ? '放弃刚拍的照片？' : '放弃本次整理？',
        detail: singleShot
          ? '还没有加入草稿。退出后灵元不会保留这张照片和校对文字，旧草稿不变。'
          : '还没有加入草稿的照片和校对文字不会保留。相册原图和旧草稿不变。',
        action: singleShot ? '放弃照片' : '放弃整理',
        proceed: closePhoto,
      })
    else closePhoto()
  }

  return {
    photos,
    chosen,
    photo,
    list,
    index,
    select,
    review,
    busy,
    problem,
    removed,
    question,
    ask,
    fresh,
    existing,
    next,
    pending,
    stop,
    back,
    add,
    shoot,
    rotate,
    applyRegion,
    move,
    remove,
    restore,
    toggle,
    toggleAll,
    limit,
    recognize,
    finishImages,
    finishReview,
    edit,
    copy,
    copyAll,
    copied: !!photo && copied === photo.id,
  }
}
export type Batch = ReturnType<typeof usePhotoBatch>
