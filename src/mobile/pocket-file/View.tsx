import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Play, Square } from 'lucide-react'
import { safeError } from '../../core/app'
import { copyText } from '../../core/clipboard'
import { IsolatedPage } from '../../delivery/OutputPreview'
import VectorPreview, { type VectorState } from '../../delivery/VectorPreview'
import type { Spot } from '../../delivery/vector/audit'
import Markdown from '../../project-preview/Markdown'
import Reader from '../../text-reader/Reader'
import { Modal, Spinner } from '../../ui/primitives'
import ShareDraft from '../share-draft'
import type { PocketProps } from '.'
import { decode } from './format'
import '../../project-preview/pane.css'
import './view.css'

type Props = PocketProps & { close: () => void; choose: boolean; ask: (show: boolean) => void }
type Content = NonNullable<Awaited<ReturnType<typeof decode>>>

export default function View(props: Props) {
  const { file, close } = props
  const [legacy, retry] = useState(false)
  const [value, read] = useState<Content | { error: string; retry?: boolean }>()
  useEffect(() => {
    let active = true
    decode(file, legacy)
      .then((content) => {
        if (!active) return
        read(content ?? { error: '无法按 UTF-8 解码。旧版中文文件可尝试其他编码。', retry: true })
      })
      .catch((e) => {
        if (active) read({ error: safeError(e) })
      })
    return () => {
      active = false
    }
  }, [file, legacy])

  if (!value || 'error' in value)
    return (
      <Modal title={file.name} small close={close}>
        {value ? (
          <div className="stack" role="alert">
            {value.error}
            {value.retry && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  read(undefined)
                  retry(true)
                }}
              >
                按 GB18030 读取
              </button>
            )}
            <button type="button" className="text-btn" onClick={close}>
              返回打开方式
            </button>
          </div>
        ) : (
          <Spinner />
        )}
      </Modal>
    )
  return <Preview {...props} content={value} />
}

function Preview({
  file,
  kind,
  caption,
  close,
  closeBatch,
  content,
  choose,
  ask,
}: Props & { content: Content }) {
  const { text, encoding } = content
  const vector = kind === 'svg'
  const html = kind === 'html'
  const markdown = kind === 'markdown' && text.length <= 100_000
  const [display, show] = useState(vector || markdown)
  const [timeline] = useState<VectorState>(() => ({}))
  const [spot, mark] = useState<Spot>()
  const [scale, resize] = useState(100)
  const [copy, status] = useState<'done' | 'error'>()
  const [busy, lock] = useState(false)
  const [place] = useState({})
  const files = useMemo(() => [{ path: file.name, text }], [file, text])
  const running = html && display

  // Only transfer the reviewed text, never a running page, its form data,
  // hidden sibling files or any local path inferred from another application.
  const material = useMemo(
    () => (choose ? [new File([text], file.name, { type: 'text/plain' })] : []),
    [choose, file, text],
  )
  const note = encoding === 'gb18030' ? '按 GB18030 解码，请核对文字。' : undefined

  useEffect(() => {
    if (!running) return
    const stop = () => show(false)
    const hide = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
    }
  }, [running])

  const back = () => (running ? show(false) : close())
  const toggle = () => {
    if (document.hidden) return
    show(!display)
  }
  const captionText = display && vector ? '复制源码' : '复制全文'
  const origin = html
    ? '网页源码'
    : vector
      ? 'SVG 源码'
      : kind === 'markdown'
        ? 'Markdown 原文'
        : '本机文本'

  return (
    <Modal
      title={file.name}
      extra="ly-incoming-file"
      wide
      close={back}
      foot={
        <>
          <button
            type="button"
            className="text-btn"
            aria-label={captionText}
            onClick={() =>
              void copyText(text)
                .then(() => status('done'))
                .catch(() => status('error'))
            }
          >
            {copy === 'done' ? <Check size={16} /> : <Copy size={16} />}
            <span role="status">{copy === 'done' ? '已复制' : captionText}</span>
          </button>
          <button
            type="button"
            className="btn primary"
            aria-haspopup="dialog"
            onClick={() => {
              if (running) show(false)
              ask(true)
            }}
          >
            交给助手
          </button>
        </>
      }
    >
      <div className="ly-incoming-bar">
        {vector || markdown ? (
          <div className="switch-tabs" role="group" aria-label="查看方式">
            <button type="button" aria-pressed={display} data-active={display} onClick={() => show(true)}>
              {vector ? '图像' : '排版'}
            </button>
            <button
              type="button"
              aria-pressed={!display}
              data-active={!display}
              onClick={() => {
                mark(undefined)
                show(false)
              }}
            >
              {vector ? '源码' : '原文'}
            </button>
          </div>
        ) : html ? (
          <button
            className="text-btn"
            type="button"
            onClick={toggle}
            disabled={!running && text.length > 500_000}
          >
            {running ? <Square size={15} /> : <Play size={16} />}
            {running ? '停止并看源码' : '隔离运行网页'}
          </button>
        ) : (
          <span>只读文本</span>
        )}
        {!(display && vector) && (
          <select value={scale} aria-label="显示比例" onChange={(e) => resize(Number(e.target.value))}>
            {[80, 100, 125, 150, 200].map((n) => (
              <option value={n} key={n}>
                {n}%
              </option>
            ))}
          </select>
        )}
      </div>
      {html && (
        <p className="ly-incoming-note">
          {running
            ? '本机隔离运行中。请勿输入账号和密码。'
            : text.length > 500_000
              ? '网页超过 50 万字符，仅显示源码。'
              : '当前只显示源码。仅对可信文件运行脚本。'}
        </p>
      )}
      {kind === 'markdown' && !markdown && <p className="ly-incoming-note">文件较大，仅显示原文。</p>}
      {copy === 'error' && <p role="alert">无法复制，请在原文里选择文字后复制。</p>}
      <div className="ly-incoming-body" style={{ '--read-scale': scale / 100 } as CSSProperties}>
        {!display ? (
          <Reader source={{ name: file.name, text, origin, note, initial: spot }} close={close} />
        ) : vector ? (
          <VectorPreview
            file={files[0]}
            memory={timeline}
            source={(location) => {
              mark(location)
              show(false)
            }}
          />
        ) : markdown ? (
          <div className="lypf">
            <Markdown text={text} place={place} onSelect={() => {}} />
          </div>
        ) : (
          running && (
            <div className="ly-incoming-web">
              <IsolatedPage file={files[0]} all={files} />
            </div>
          )
        )}
      </div>
      {choose &&
        createPortal(
          <Modal
            title="交给助手"
            small
            close={() => {
              if (!busy) ask(false)
            }}
            hint={
              html
                ? '加入网页源码，不包含预览中填写的数据。'
                : vector
                  ? '加入图片源码，可继续补写问题。'
                  : '加入文件原文，可继续补写问题。'
            }
          >
            <p className="ly-incoming-name">
              <bdi>{file.name}</bdi>
            </p>
            {text.length > 120000 && <p className="ly-incoming-note">草稿只会保留文件前 12 万字符。</p>}
            {caption.trim() && (
              <details className="ly-intake-note">
                <summary>将一并加入随附文字 · {caption.length} 字符</summary>
                <p>{caption}</p>
              </details>
            )}
            <ShareDraft files={material} text={caption} disabled={busy} lock={lock} close={closeBatch} />
          </Modal>,
          document.body,
        )}
    </Modal>
  )
}
