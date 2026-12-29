import { useMemo, useRef } from 'react'
import type { Paper, Work } from '../studio/model'
import { PaperPreview } from '../studio/documents/PaperPreview'
import { compileCitations } from '../studio/research/citations'
import { previewMath } from '../studio/documents/typesetting'
import { outlineOf } from '../studio/documents/thesis/plan'
import { warn } from '../core/app'
import { platform } from '../platform'
import '../studio/studio.css'
import '../studio/documents/paper.css'
import '../studio/documents/thesis/thesis.css'

export default function Preview({
  work,
  reveal,
}: {
  work: Work<Paper>
  reveal: (start: number, length: number) => void
}) {
  const preview = useRef<HTMLDivElement>(null)
  const { text, references, citationStyle } = work.content
  const citations = useMemo(
    () => compileCitations(text, references, citationStyle),
    [text, references, citationStyle],
  )
  const reading = useMemo(() => previewMath(citations.markdown), [citations.markdown])
  const structure = useMemo(() => outlineOf(text), [text])
  return (
    <div className="lyx-studio ly-writing-preview">
      <PaperPreview
        value={work.content}
        preview={preview}
        reading={reading}
        structure={structure}
        title={work.title}
        citations={citations}
        focus={(at, end) => reveal(at, end - at)}
        openExternal={(url) => {
          if (/^https?:\/\//i.test(url)) void platform.openUrl(url).catch(warn)
        }}
      />
    </div>
  )
}
