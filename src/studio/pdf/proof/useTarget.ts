import { useEffect, useMemo, useState } from 'react'
import type { StudioLocator } from '../../contract'
import { stampOf } from '../../reading/documents'
import { locate, type Resolution } from './target'

/** Only compare the requested page and layer. A late digest must never
 * light up a previous page while the reader is turning or changing OCR. */
export function useTarget(
  request: StudioLocator | undefined,
  page: number,
  total: number,
  native: string | undefined,
  ocr: string | undefined,
  fileStamp: string | undefined,
) {
  const proof = request?.pdfTarget
  const body = proof?.layer === 'ocr' ? (ocr ?? '') : native
  const needsStamp = !!body && !!proof?.pageStamp && request?.page === page
  const [digest, check] = useState<{ text: string; stamp: string }>()
  useEffect(() => {
    if (!needsStamp || !body) {
      check(undefined)
      return
    }
    let live = true
    void stampOf(body)
      .then((stamp) => {
        if (live) check({ text: body, stamp })
      })
      .catch(() => {
        if (live) check({ text: body, stamp: '' })
      })
    return () => {
      live = false
    }
  }, [needsStamp, body])
  return useMemo((): Resolution => {
    if (!proof || !request || !total) return { state: 'idle' }
    if (request.page !== page && request.page && request.page <= total) return { state: 'idle' }
    if (proof.layer !== 'annotation' && (body === undefined || (needsStamp && digest?.text !== body)))
      return { state: 'checking' }
    return locate(request, page, total, body ?? '', fileStamp, digest?.stamp)
  }, [request, proof, page, total, body, fileStamp, needsStamp, digest])
}
