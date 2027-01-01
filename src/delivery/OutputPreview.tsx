import { useState, useEffect, useRef } from 'react'
import { Copy, RotateCw } from 'lucide-react'
import { copyText } from '../core/clipboard'
import { safeError, toast, warn } from '../core/app'
import { mountFrame, preparePage } from '../code/preview'
import type { Source } from './files'
import { InlineReader } from '../text-reader'
import VectorPreview, { type VectorState } from './VectorPreview'
import type { Spot } from './vector/audit'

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

export default function OutputPreview({
  file,
  all,
  revise,
}: {
  file: Source
  all: Source[]
  revise?: (note: string) => void
}) {
  const html = /\.html?$/i.test(file.path),
    svg = /\.svg$/iu.test(file.path)
  const [source, show] = useState(!html && !svg)
  const [revision, reload] = useState(0)
  const [spot, mark] = useState<Spot>()
  const memory = useRef<VectorState>({})
  return (
    <div className="ly-output-view">
      <div className="row wrap">
        {(html || svg) && (
          <>
            <div className="switch-tabs">
              <button data-active={!source} onClick={() => show(false)}>
                效果
              </button>
              <button
                data-active={source}
                onClick={() => {
                  if (!source) mark(undefined)
                  show(true)
                }}
              >
                源码
              </button>
            </div>
            {!source && (
              <button
                className="text-btn"
                onClick={() => {
                  memory.current = {}
                  reload((n) => n + 1)
                }}
              >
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
          <InlineReader name={file.path} text={file.text} initial={spot} origin="对话交付文件" />
        ) : html ? (
          <IsolatedPage file={file} all={all} />
        ) : (
          <VectorPreview
            file={file}
            memory={memory.current}
            revise={revise}
            source={(location) => {
              mark(location)
              show(true)
            }}
          />
        )}
      </div>
    </div>
  )
}
