import { useEffect, useState } from 'react'
import { FileCode2, FileDown, Globe2 } from 'lucide-react'
import type { Source } from '../../delivery/files'
import { formatBytes } from '../../shared/lan'
import StaticPage from './StaticPage'
import './relay.css'

const encoder = new TextEncoder()
export const preferred = (files: Source[]) =>
  files.find((f) => /(?:^|\/)index\.html?$/i.test(f.path)) ??
  files.find((f) => /\.html?$/i.test(f.path)) ??
  files[0]

export function useExpiry(until: number) {
  const [, tick] = useState(0)
  useEffect(() => {
    const left = until - Date.now()
    if (left <= 0) return
    const timer = setTimeout(() => tick((n) => n + 1), Math.min(left + 20, 0x7fffffff))
    return () => clearTimeout(timer)
  }, [until])
  return until <= Date.now()
}

export function Reader({
  files,
  save,
  busy,
}: {
  files: Source[]
  save?: (file: Source) => void
  busy?: boolean
}) {
  const [path, choose] = useState(() => preferred(files).path)
  const file = files.find((f) => f.path === path) ?? preferred(files)
  const [layout, draw] = useState(false)
  const html = /\.html?$/i.test(file.path)
  return (
    <div className="ly-copy-reader">
      <div className="ly-copy-list" aria-label="本次交付的文件清单" role="group">
        {files.map((f) => {
          const Icon = /\.html?$/i.test(f.path) ? Globe2 : FileCode2
          return (
            <button
              key={f.path}
              type="button"
              title={f.path}
              aria-pressed={f === file}
              onClick={() => {
                choose(f.path)
                draw(false)
              }}
            >
              <Icon size={15} />
              <bdi>{f.path}</bdi>
              <small>{formatBytes(encoder.encode(f.text).length)}</small>
            </button>
          )
        })}
      </div>
      <section className="ly-copy-body">
        <bdi>{file.path}</bdi>
        <div>
          {html ? (
            <div className="switch-tabs">
              <button
                type="button"
                data-active={!layout}
                aria-pressed={!layout}
                onClick={() => draw(false)}
              >
                源码
              </button>
              <button type="button" data-active={layout} aria-pressed={layout} onClick={() => draw(true)}>
                静态页面
              </button>
            </div>
          ) : (
            <small>只读预览 · UTF-8</small>
          )}
          {save && (
            <button className="text-btn" type="button" disabled={busy} onClick={() => save(file)}>
              <FileDown size={15} />
              另存此文件
            </button>
          )}
        </div>
        {html && layout ? (
          <StaticPage page={file} files={files} />
        ) : (
          <pre key={file.path} tabIndex={0} aria-label={file.path + ' 的内容'} dir="ltr">
            {file.text || <span>空文件</span>}
          </pre>
        )}
      </section>
    </div>
  )
}
