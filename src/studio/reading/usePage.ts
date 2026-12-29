import { useEffect, useState } from 'react'
import { errorText } from '../model'
import { readPage, type Page, type Reader, type Readers } from './documents'

type BookState = { books: Readers; file: string; reader?: Reader; error?: string }
type PageState = { reader: Reader; number: number; page?: Page; error?: string }

export function useReader(books: Readers, file: string) {
  const [info, set] = useState<BookState>()
  useEffect(() => {
    set(undefined)
    if (!file) return
    let live = true
    const lease = books.take(file)
    void lease.task
      .then((reader) => {
        if (live) set({ books, file, reader })
      })
      .catch((e) => {
        if (live) set({ books, file, error: errorText(e) })
      })
    return () => {
      live = false
      lease.release()
    }
  }, [books, file])
  return info?.file === file && info.books === books ? info : undefined
}

export function usePage(books: Readers, file: string, number: number) {
  const info = useReader(books, file)
  const reader = info?.reader
  const [state, set] = useState<PageState>()
  useEffect(() => {
    set(undefined)
    if (!reader) return
    const controller = new AbortController()
    void readPage(reader, number, controller.signal, true)
      .then((page) => {
        if (!controller.signal.aborted) set({ reader, number, page })
      })
      .catch((e) => {
        if (!controller.signal.aborted) set({ reader, number, error: errorText(e) })
      })
    return () => {
      controller.abort()
      void reader.pdf
        .getPage(number)
        .then((sheet) => sheet.cleanup())
        .catch(() => {})
    }
  }, [reader, number])
  const ready = state?.reader === reader && state?.number === number
  return {
    reader,
    page: ready ? state?.page : undefined,
    error: info?.error || (ready ? state?.error : undefined),
  }
}
