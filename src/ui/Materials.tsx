import { lazy, Suspense, useLayoutEffect, useState } from 'react'
import { imageTarget, watchImage, type Target } from '../materials/image-draft/target'
import { ChevronRight, FileText, History, Paperclip, X } from 'lucide-react'
import type { Snippet } from './snippet'
import { patchThread, short, show } from '../core/app'
import type { Attachment, ChatEntry, Thread } from '../core/types'
import { formatBytes } from '../shared/lan'
import { localAnswer } from '../code/reply-links/eligible'
import { Loading, Modal, Row, Toggle } from './primitives'
import './materials.css'

const DraftImage = lazy(() => import('../materials/image-draft'))
const SnippetRunner = lazy(() => import('./SnippetRunner'))
const Preview = lazy(() => import('./MaterialPreview'))
const Markdown = lazy(() => import('./Markdown').then((m) => ({ default: m.Markdown })))

export function MaterialChip({ file, execute }: { file: Attachment; execute: boolean }) {
  const [open, edit] = useState<{ file: Attachment; image?: Target }>()
  const close = () => edit(undefined)
  useLayoutEffect(() => {
    if (open?.image) return watchImage(open.image, close)
  }, [open])
  const text = file.onDemand
    ? '按需查阅 · '
    : file.analysis
      ? '本机分析 · '
      : (file.work || file.sourceVersion) && execute
        ? '可修订 · '
        : file.excerpt
          ? '选段 · '
          : file.reuse === false
            ? '仅本轮 · '
            : ''
  return (
    <>
      <span className="chip ly-compose-file">
        <button
          onClick={() => edit({ file, image: file.image ? imageTarget(file) : undefined })}
          aria-label={'检查附件 ' + file.name}
          title={'检查 ' + file.name + ' · ' + formatBytes(file.size)}
        >
          {file.image ? <img src={file.image} alt="" /> : <FileText size={14} />}
          <span>
            {text}
            {short(file.name, 23)}
          </span>
        </button>
        <button
          aria-label={'移除附件 ' + file.name}
          title="移除附件"
          onClick={() => show((s) => ({ attachments: s.attachments.filter((a) => a !== file) }))}
        >
          <X size={14} />
        </button>
      </span>
      {open?.file === file && (
        <Suspense fallback={<Loading />}>
          {open.image ? (
            <DraftImage target={open.image} close={close} />
          ) : (
            <Preview
              file={file}
              change={
                file.image
                  ? undefined
                  : (value) =>
                      show((s) => ({ attachments: s.attachments.map((a) => (a === file ? value : a)) }))
              }
              close={close}
            />
          )}
        </Suspense>
      )}
    </>
  )
}

export function SentFiles({ files }: { files: Attachment[] }) {
  const [picked, set] = useState<Attachment>()
  return (
    <div className="msg-attachments">
      {files.map((file, index) => (
        <button
          key={file.id + index}
          className={file.image ? 'ly-file-picture' : 'chip'}
          title={'查看附件 ' + file.name}
          onClick={() => set(file)}
        >
          {file.image ? (
            <img src={file.image} alt={file.name} />
          ) : (
            <>
              <FileText size={14} />
              <span>
                {file.onDemand
                  ? '按需查阅 · '
                  : file.analysis
                    ? '本机分析 · '
                    : file.reuse === false
                      ? '仅本轮 · '
                      : ''}
                {file.name}
              </span>
            </>
          )}
        </button>
      ))}
      {picked && (
        <Suspense fallback={null}>
          <Preview file={picked} close={() => set(undefined)} />
        </Suspense>
      )}
    </div>
  )
}

export function FollowUp({
  thread,
  earlier,
}: {
  thread: Thread
  earlier: { entry: string; file: Attachment }[]
}) {
  const [open, manage] = useState(false)
  const [selected, pick] = useState<Attachment>()
  const enabled = thread.usePriorMaterials !== false
  return (
    <>
      <button className="chip" onClick={() => manage(true)} title="查看并管理本次追问可以带入的上文附件">
        <History size={14} />
        {enabled ? '上文资料 · ' + earlier.length : '不带上文资料'}
        <ChevronRight size={13} />
      </button>
      {open && (
        <Modal
          title="上文资料"
          close={() => manage(false)}
          hint="本次追问可从前 10 条有效消息中选用近期的文字材料。新附件优先，总计最多 10 份。"
        >
          <Row title="追问时沿用上文资料" note="对这条对话后续发起的追问生效，包括其他设备发回的回复。">
            <Toggle
              value={enabled}
              label="追问时沿用上文资料"
              onChange={(v) => patchThread(thread.id, () => ({ usePriorMaterials: v }))}
            />
          </Row>
          <div className="group-list ly-earlier-files">
            {earlier.map(({ file, entry }) => (
              <Row
                icon={FileText}
                key={entry + file.id}
                title={file.name}
                note={
                  (enabled ? '可带入' : '已暂停') + ' · ' + file.text!.length.toLocaleString() + ' 字符'
                }
                onClick={() => pick(file)}
              />
            ))}
          </div>
          <p className="footnote">
            只影响上文附件的自动带入，之前的提问和回答仍可能作为上下文。图片与本机分析表不会自动带入。要换一个完全独立的问题，可新开对话。
          </p>
        </Modal>
      )}
      {selected && (
        <Suspense fallback={null}>
          <Preview file={selected} close={() => pick(undefined)} />
        </Suspense>
      )}
    </>
  )
}

// References stay in the originating profile. The encrypted peer receives the
// answer itself without the attached files or their local identifiers.
export function AnswerText({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const [slot, choose] = useState<number>()
  const [snippet, trial] = useState<Snippet>()
  const canRun = !thread.origin && entry.role === 'assistant' && entry.state === 'done' && !entry.windowTask
  const refs = thread.origin ? undefined : entry.materialRefs
  const files = refs?.map((r) => {
    const message = thread.entries.find((m) => m.id === r.entry)
    return (
      message?.attachments?.find((f) => f.id === r.file) ??
      message?.plan?.materials?.find((f) => f.id === r.file)
    )
  })
  const selected = slot && files?.[slot - 1]
  const preview = slot && refs?.[slot - 1]
  const canOpen = files?.flatMap((file, i) => (file && refs?.[i].lengths.some((n) => n > 0) ? [i + 1] : []))
  return (
    <>
      <Suspense fallback={<div className="markdown">{entry.text}</div>}>
        <Markdown
          prose={canRun ? entry.id : undefined}
          localThread={canRun ? thread.id : undefined}
          folder={canRun ? thread.workspace?.id : undefined}
          projectSteps={canRun && localAnswer(thread, entry) ? entry.steps : undefined}
          text={entry.text}
          sources={canOpen}
          openSource={choose}
          onTrial={canRun ? trial : undefined}
        />
      </Suspense>
      {snippet && canRun && (
        <Suspense fallback={<Loading />}>
          <SnippetRunner
            key={entry.id}
            source={snippet}
            message={entry.id}
            thread={thread.id}
            close={() => trial(undefined)}
          />
        </Suspense>
      )}
      {!!canOpen?.length && (
        <div className="ly-input-sources" aria-label="本轮文字资料">
          <Paperclip size={14} />
          {canOpen.map((i) => {
            const file = files![i - 1]!
            const lengths = refs![i - 1].lengths
            const trimmed = lengths.some((n) => n < (file.text?.length || 0))
            return (
              <button key={i} title={file.name} onClick={() => choose(i)}>
                <b>D{i}</b>
                <span>{short(file.name, 33)}</span>
                {trimmed && <small>{'onDemand' in file && file.onDemand ? '按需查阅' : '有截取'}</small>}
              </button>
            )
          })}
        </div>
      )}
      {selected && preview && (
        <Suspense fallback={null}>
          <Preview
            file={selected}
            position={slot}
            lengths={preview.lengths}
            close={() => choose(undefined)}
          />
        </Suspense>
      )}
    </>
  )
}
