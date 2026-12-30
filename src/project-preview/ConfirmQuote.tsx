import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Attachment } from '../core/types'
import { show, ui } from '../core/app'
import { selected } from '../core/material'
import MaterialPreview from '../ui/MaterialPreview'
import { CodeRange } from '../materials/mentions/CodeRange'
import { DocumentRange } from '../materials/mentions/DocumentRange'
import { codeMaterial, type ProjectQuote } from '../materials/mentions/project'
import { originOf } from '../materials/mentions/copies'
import { placeAt, quotation } from '../materials/mentions/find'
import { stillHere, type Session } from '../materials/mentions/useMention'
import { check, sameThread, type Context } from './source'
import '../ui/materials.css'
import '../materials/mentions/project.css'

/** The quote dialog reuses the composer's review, masks, deduplication
 * and limits. It never dispatches a message or switches the conversation. */
export default function ConfirmQuote({
  ctx,
  quote,
  close,
  toChat,
}: {
  ctx: Context
  quote: ProjectQuote
  close: () => void
  toChat: () => void
}) {
  const [session] = useState<Session>(() => {
    const draft = ui().draft
    return {
      owner: ctx.owner,
      page: 'thread',
      thread: ctx.thread,
      folder: { id: ctx.project.id, name: ctx.project.name },
      draft,
      from: draft.length,
      to: draft.length,
      browser: true,
      query: '',
    }
  })
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  function guard() {
    check(ctx)
    if (!alive.current || !stillHere(session) || quote.projectId !== ctx.project.id)
      throw Error('草稿或项目发生变化，请重新核对后再加入。')
  }
  async function approve(view: Attachment, item: Attachment, inline: boolean) {
    guard()
    const safe = await codeMaterial(quote, view, item, inline, () => ui().attachments)
    guard()
    return { ...safe, source: originOf(ctx.owner, ctx.project.id, ctx.project.name) }
  }
  function finish(value: Attachment, inline: boolean) {
    guard()
    if (inline) {
      const result = placeAt(session, quotation(value.name, value.text ?? ''))
      if (result.draft.length > 60000) throw Error('提问超过 60,000 字符，请采用文字附件或缩小选段。')
      show({ draft: result.draft })
    } else selected(value)
    toChat()
    requestAnimationFrame(() => {
      if (!sameThread(ctx.owner, ctx.thread, ctx.project.id)) return
      const el = document.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
      if (el && el.value === ui().draft) {
        el.focus({ preventScroll: true })
        el.setSelectionRange(el.value.length, el.value.length)
      }
    })
  }
  return createPortal(
    <MaterialPreview
      file={quote.file}
      close={close}
      change={(value) => finish(value, false)}
      quote={{
        source: quote.source,
        inline: (value) => finish(value, true),
        check: approve,
        range: (control) =>
          quote.document ? (
            <DocumentRange doc={quote.document} path={quote.path} control={control} />
          ) : (
            <CodeRange source={quote} control={control} />
          ),
      }}
    />,
    document.body,
  )
}
