import { useState, useEffect, useRef } from 'react'
import { Copy, RotateCw } from 'lucide-react'
import { copyText } from '../core/clipboard'
import { safeError, toast, warn } from '../core/app'
import { mountFrame, preparePage } from '../code/preview'
import type { Source } from './files'
import { InlineReader } from '../text-reader'

export function IsolatedPage({ file, all }: { file: Source; all: Source[] }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [errors, set] = useState<string[]>([])
  useEffect(() => {
    let active = true,
      end: (() => void) | undefined
    const issue = (value: unknown) => {
      if (active) set((s) => (s.length >= 3 ? s : [...s, safeError(value).slice(0, 240)]))
    }
    void preparePage(file, async (name) => {
      const found = all.find((f) => f.path === name)
      if (!found) throw Error('缺少本地依赖文件 ' + name)
      return found.text
    })
      .then((value) => {
        if (!active || !frame.current) return
        end = mountFrame(
          frame.current,
          value,
          (v, bad) => {
            if (bad) issue(v)
          },
          () => {},
        )
      })
      .catch(issue)
    return () => {
      active = false
      end?.()
    }
  }, [file, all])
  return (
    <>
      <iframe title="本机网页预览" ref={frame} sandbox="allow-scripts" referrerPolicy="no-referrer" />
      {errors.length > 0 && (
        <div className="alert-panel" role="status">
          {errors.join(' · ')}
        </div>
      )}
    </>
  )
}

function Picture({ file }: { file: Source }) {
  const [url, set] = useState('')
  const [bad, error] = useState(false)
  useEffect(() => {
    const href = URL.createObjectURL(new Blob([file.text], { type: 'image/svg+xml' }))
    set(href)
    return () => URL.revokeObjectURL(href)
  }, [file])
  if (bad) return <div className="alert-panel">SVG 未能显示，请在源码中检查是否缺少结束标签。</div>
  return url ? <img alt="SVG 效果预览" src={url} onError={() => error(true)} /> : null
}

export default function OutputPreview({ file, all }: { file: Source; all: Source[] }) {
  const html = /\.html?$/i.test(file.path),
    svg = /\.svg$/iu.test(file.path)
  const [source, show] = useState(!html && !svg)
  const [revision, reload] = useState(0)
  return (
    <div className="ly-output-view">
      <div className="row wrap">
        {(html || svg) && (
          <>
            <div className="switch-tabs">
              <button data-active={!source} onClick={() => show(false)}>
                效果
              </button>
              <button data-active={source} onClick={() => show(true)}>
                源码
              </button>
            </div>
            {!source && (
              <button className="text-btn" onClick={() => reload((n) => n + 1)}>
                <RotateCw size={15} />
                重新预览
              </button>
            )}
          </>
        )}
        <div className="flex-1" />
        <button
          className="text-btn"
          onClick={() =>
            void copyText(file.text)
              .then(() => toast('已复制文件内容'))
              .catch(warn)
          }
        >
          <Copy size={14} />
          复制全文
        </button>
      </div>
      <div className="ly-output-stage" key={revision}>
        {source ? (
          <InlineReader name={file.path} text={file.text} origin="对话交付文件" />
        ) : html ? (
          <IsolatedPage file={file} all={all} />
        ) : (
          <Picture file={file} />
        )}
      </div>
    </div>
  )
}
