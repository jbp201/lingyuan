import { useEffect, useRef, useState } from 'react'
import { CircleCheckBig, FileCheck2, FolderOpen, ShieldCheck, X } from 'lucide-react'
import { verifyRelease, type Release } from '../catalog/release'
import type { Progress } from '../catalog/verify.worker'
import { formatBytes } from '../shared/lan'
import { IconButton } from './primitives'
import './verify-download.css'

type Result = { file: string; digest?: string; error?: string; matched?: string }

export default function VerifyDownload({ latest }: { latest?: Release }) {
  const [custom, override] = useState<Release>()
  const [result, finish] = useState<Result>()
  const [progress, advance] = useState<number>()
  const [warning, warn] = useState('')
  const packageInput = useRef<HTMLInputElement>(null)
  const manifestInput = useRef<HTMLInputElement>(null)
  const worker = useRef<Worker | null>(null)
  const generation = useRef(0)
  const target = custom || latest
  const cancel = () => {
    generation.current++
    worker.current?.terminate()
    worker.current = null
    advance(undefined)
    finish(undefined)
    warn('')
  }
  useEffect(
    () => () => {
      generation.current++
      worker.current?.terminate()
    },
    [],
  )
  const setManifest = async (file: File) => {
    cancel()
    override(undefined)
    const current = generation.current
    try {
      if (file.size > 800000) throw Error()
      const release = await verifyRelease(await file.text())
      if (generation.current === current) override(release)
    } catch {
      if (generation.current === current)
        warn('没有通过发布清单签名检查。请在灵元 GitHub 发布页选择 release.json。')
    }
  }
  const check = async (file: File) => {
    if (!target) return
    cancel()
    const current = generation.current
    const items = target.files.filter((f) => f.bytes === file.size)
    if (!items.length) {
      finish({
        file: file.name,
        error: '文件大小未匹配 ' + target.version + ' 的发布记录。请检查版本和下载是否完整。',
      })
      return
    }
    advance(0)
    finish({ file: file.name })
    const complete = (result: Result) => {
      if (generation.current !== current) return
      worker.current?.terminate()
      worker.current = null
      advance(undefined)
      finish(result)
    }
    try {
      const checker = (worker.current = new Worker(
        new URL('../catalog/verify.worker.ts', import.meta.url),
        { type: 'module' },
      ))
      checker.onmessage = ({ data }: MessageEvent<Progress>) => {
        if (generation.current !== current) return
        if (data.error) complete({ file: file.name, error: data.error })
        else if (data.digest) {
          const match = items.find((f) => f.sha256 === data.digest)
          complete({
            file: file.name,
            digest: data.digest,
            matched: match?.name,
            error: match ? undefined : 'SHA-256 与签名清单不一致，请勿运行该文件。',
          })
        } else advance(data.progress)
      }
      checker.onerror = () => complete({ file: file.name, error: '校验未完成。请重试或手动比对 SHA-256。' })
      checker.postMessage(file)
    } catch {
      complete({ file: file.name, error: '当前设备无法读取校验文件。' })
    }
  }
  return (
    <details
      className="ly-verify"
      onToggle={(e) => {
        if (!e.currentTarget.open) cancel()
      }}
    >
      <summary>
        <FileCheck2 size={17} />
        校验下载的安装包
      </summary>
      <div>
        <input
          ref={packageInput}
          hidden
          type="file"
          accept=".exe,.zip,.apk,.html"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void check(file)
          }}
        />
        <input
          ref={manifestInput}
          hidden
          type="file"
          accept=".json"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void setManifest(file)
          }}
        />
        <p>选择已下载的文件，在本机核对签名清单中的大小和 SHA-256。不会上传或运行文件。</p>
        {target && (
          <div className="ly-verify-target">
            <ShieldCheck size={15} />
            已验证 {target.version} 的{custom ? '本地' : '在线'}清单
            {custom && latest && (
              <button
                className="text-btn"
                onClick={() => {
                  cancel()
                  override(undefined)
                }}
              >
                使用在线清单
              </button>
            )}
          </div>
        )}
        {!target && <p>离线时可选用对应版本的签名文件 release.json。</p>}
        <div className="row wrap">
          {target && (
            <button
              className="btn sm"
              disabled={progress !== undefined}
              onClick={() => packageInput.current?.click()}
            >
              <FolderOpen size={15} />
              选择安装包
            </button>
          )}
          <button className="text-btn" onClick={() => manifestInput.current?.click()}>
            选择本机清单
          </button>
        </div>
        {warning && <p role="alert">{warning}</p>}
        {result && (
          <div className="ly-verify-result" aria-live="polite">
            <strong>{result.file}</strong>
            {progress !== undefined && (
              <div className="row">
                <progress value={progress} max={100} />
                <span>{progress}%</span>
                <IconButton label="取消校验" icon={X} onClick={cancel} />
              </div>
            )}
            {result.matched && (
              <p>
                <CircleCheckBig size={16} />
                文件与清单一致 · {result.matched}
              </p>
            )}
            {result.error && <p role="alert">{result.error}</p>}
            {result.digest && <code>{result.digest}</code>}
            <small>
              本版文件大小 ·{' '}
              {target?.files
                .filter((f) => f.type !== 'guide')
                .map((f) => f.type.toUpperCase() + ' ' + formatBytes(f.bytes))
                .join('，')}
            </small>
          </div>
        )}
      </div>
    </details>
  )
}
