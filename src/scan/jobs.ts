import { useEffect, useRef, useState } from 'react'
import { toast, warn } from '../core/app'
import { platform } from '../platform'
import { base64Encode } from '../shared/lan'
import type { Progress, ScanBook, ScanPage, ScanProps } from './contract'
import { imageVersion } from './geometry'
import { importPage, renderScan } from './images'
import type { Archive } from './library'
import { outputTitle, pageText } from './marks'
import { isPdf, usePdfImport } from './pdf-import'
import { buildPdf, type PdfOptions } from './pdf'

export type Output =
  'pdf' | 'share' | 'studio-pdf' | 'document' | 'note' | 'text' | 'chat' | 'image' | 'visual'
type Task = (signal: AbortSignal, step: (index: number, pages?: number) => void) => Promise<void>

function fileBase(book: ScanBook) {
  return (
    outputTitle(book)
      .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
      .slice(0, 90)
      .replace(/[. ]+$/, '') || '扫描件'
  )
}
export function recognizedText(book: ScanBook, markdown = false) {
  return book.pages
    .map((page, i) => {
      const text = pageText(page).trim()
      return text ? `${markdown ? '## ' : ''}第 ${i + 1} 页\n\n${text}` : ''
    })
    .filter(Boolean)
    .join('\n\n')
}

async function deliver(
  props: ScanProps,
  book: ScanBook,
  current: ScanPage,
  output: Output,
  options: PdfOptions,
  signal: AbortSignal,
  step: (index: number) => void,
) {
  const title = outputTitle(book),
    name = fileBase(book)
  const index = book.pages.indexOf(current) + 1
  if (output === 'pdf' || output === 'share' || output === 'studio-pdf') {
    const bytes = await buildPdf(props.scope, book, options, signal, step)
    const filename = name + '.pdf'
    if (output === 'studio-pdf') {
      if (bytes.length > 50 * 1024 * 1024)
        throw new Error('这份 PDF 超过办公区的 50 MB 上限，请选用紧凑模式或直接保存文件。')
      props.openStudio({ kind: 'pdf', title, file: { name: filename, bytes } })
    } else if (output === 'share' && platform.shareFile) {
      await platform.shareFile(filename, 'application/pdf', bytes)
    } else await platform.saveFile(filename, 'application/pdf', bytes)
    return
  }
  if (output === 'image' || output === 'visual') {
    const image = await renderScan(props.scope, current, 'print', signal)
    const bytes = new Uint8Array(await image.blob.arrayBuffer())
    signal.throwIfAborted()
    const filename = `${name}-${String(index).padStart(2, '0')}.jpg`
    if (output === 'visual') {
      props.askChat('请帮我阅读这页扫描件。', [
        {
          id: crypto.randomUUID(),
          name: filename,
          kind: 'image',
          size: bytes.length,
          image: 'data:image/jpeg;base64,' + base64Encode(bytes),
          source: '随手扫描',
        },
      ])
    } else await platform.saveFile(filename, 'image/jpeg', bytes)
    return
  }
  const text = recognizedText(book, output === 'document' || output === 'note')
  if (!text) throw new Error('请先识别或填写页面文字。')
  if (output === 'document') props.openStudio({ kind: 'document', title, text })
  else if (output === 'note') {
    await props.saveNote({ title, content: text, source: '随手扫描', tags: ['扫描件'] })
    toast('已保存到笔记')
  } else {
    const bytes = new TextEncoder().encode(text)
    if (output === 'chat') {
      props.askChat('请整理这份扫描资料的要点，引用时保留页码。', [
        {
          id: crypto.randomUUID(),
          name: name + '.txt',
          text,
          kind: 'file',
          size: bytes.length,
          source: '随手扫描',
        },
      ])
    } else await platform.saveFile(name + '.txt', 'text/plain;charset=utf-8', bytes)
  }
}

export function useScanJobs(props: ScanProps, archive: Archive, onAdded: (crop: boolean) => void) {
  const active = useRef<AbortController | null>(null)
  const { prompt, importPdf } = usePdfImport()
  const [progress, show] = useState<Progress>()
  useEffect(() => {
    const stop = () => active.current?.abort()
    window.addEventListener('lingyuan:scope-leave', stop)
    return () => {
      stop()
      window.removeEventListener('lingyuan:scope-leave', stop)
    }
  }, [])

  async function start(label: string, total: number, task: Task) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const step = (index: number, pages?: number) =>
      show({ label, total: pages ?? total, current: index + 1 })
    step(0)
    try {
      await task(controller.signal, step)
    } catch (error) {
      if (
        !controller.signal.aborted &&
        !(error instanceof Error && 'code' in error && error.code === 'CANCELLED')
      )
        warn(error)
    } finally {
      if (active.current === controller) {
        active.current = null
        show(undefined)
      }
    }
  }

  async function importFiles(input: File[] | 'sample') {
    if (input !== 'sample' && !input.length) return
    await start('导入扫描页', input === 'sample' ? 2 : input.length, async (signal, step) => {
      const files = input === 'sample' ? await (await import('./sample')).samplePages() : input
      let imported = 0
      let skipped = 0
      async function add(file: File, pdf = false) {
        const page = await importPage(props.scope, file, signal, pdf)
        archive.add(page, imported === 0)
        if (imported === 0) onAdded(!pdf)
        imported++
      }
      for (const [index, file] of files.entries()) {
        signal.throwIfAborted()
        step(index)
        try {
          if (isPdf(file)) {
            await importPdf(file, signal, (image, n, count) => {
              step(n, count)
              return add(image, true)
            })
          } else await add(file)
        } catch (problem) {
          signal.throwIfAborted()
          if (files.length === 1) throw problem
          skipped++
        }
      }
      await archive.flush()
      if (skipped) toast(`已导入 ${imported} 页，另有 ${skipped} 份文件未能完整读取。`, 'alert')
    })
  }

  function capture() {
    const take = platform.capturePage
    if (!take) return
    return start('准备拍照', 1, async (signal) => {
      const { name, bytes } = await take()
      signal.throwIfAborted()
      const page = await importPage(
        props.scope,
        new File([Uint8Array.from(bytes)], name, { type: 'image/jpeg' }),
        signal,
      )
      archive.add(page, true)
      onAdded(true)
      await archive.flush()
    })
  }

  function recognize(pages: ScanPage[]) {
    const read = platform.recognizeText
    if (!read || !pages.length) return
    return start('本机识别文字', pages.length, async (signal, step) => {
      const failed: number[] = []
      for (const [i, page] of pages.entries()) {
        signal.throwIfAborted()
        step(i)
        try {
          const image = await renderScan(props.scope, page, 'ocr', signal)
          const bytes = new Uint8Array(await image.blob.arrayBuffer())
          signal.throwIfAborted()
          const text = (await read(bytes)).trim()
          signal.throwIfAborted()
          if (!text) throw new Error('未识别出文字，请调整边界或增强模式。')
          archive.update(page.id, { text, textFor: imageVersion(page), edited: false })
        } catch (problem) {
          signal.throwIfAborted()
          if (pages.length === 1) throw problem
          failed.push(i)
        }
      }
      await archive.flush()
      if (failed.length) toast(`有 ${failed.length} 页未能识别，原有内容已保留。`, 'alert')
      else toast(`已识别 ${pages.length} 页，请核对文字。`)
    })
  }

  function exportTo(book: ScanBook, page: ScanPage, output: Output, options: PdfOptions) {
    const pdf = output === 'pdf' || output === 'studio-pdf' || output === 'share'
    return start(pdf ? '生成 PDF' : '正在准备', pdf ? book.pages.length : 1, async (signal, step) => {
      await archive.flush()
      signal.throwIfAborted()
      await deliver(props, book, page, output, options, signal, step)
    })
  }
  return {
    progress,
    prompt,
    cancel: () => active.current?.abort(),
    importFiles,
    capture,
    recognize,
    exportTo,
  }
}
