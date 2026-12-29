import { useEffect, useState } from 'react'
import { Camera, Copy, FileScan, ImagePlus, MessageSquare, ScanText } from 'lucide-react'
import { go, id, newChat, safeError, scope, threadById, toast, ui } from '../core/app'
import { asMaterial, selected } from '../core/material'
import { copyText } from '../core/clipboard'
import { platform } from '../platform'
import { Modal, Spinner } from '../ui/primitives'
import type { Attachment } from '../core/types'
import { closePhoto, presentPhoto, takePhoto, imageForChat, usePhoto, type Frame } from './photo'
import './camera.css'

function Sheet({ frame }: { frame: Frame }) {
  const [url, preview] = useState('')
  const [job, run] = useState<string>()
  const [issue, error] = useState(frame.issue ?? '')
  const [words, change] = useState<string>()
  const [source, remember] = useState<File>()
  const file = frame.file
  useEffect(() => {
    if (!file) return
    const value = URL.createObjectURL(file)
    preview(value)
    return () => URL.revokeObjectURL(value)
  }, [file])
  const active = () => scope() === frame.owner && usePhoto.getState().frame?.key === frame.key
  function focus() {
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
  }
  function attach(value: Attachment) {
    if (!active()) return
    const where = ui()
    if (!frame.fresh && (where.thread !== frame.thread || where.page !== frame.page))
      throw Error('当前对话已切换。请关闭后回到要添加图片的对话。')
    const intoNew =
      frame.fresh || !['thread', 'home'].includes(where.page) || !!threadById(where.thread)?.origin
    if (intoNew) newChat('', { attachments: [value] })
    else selected(value)
    closePhoto()
    focus()
    toast(value.image ? '已加入图片，输入要问的问题再发送。' : '已加入核对过的文字，未附带照片。')
  }
  const execute = async (op: 'ask' | 'ocr' | 'scan' | 'use' | 'copy') => {
    if (job || !file) return
    run(op)
    error('')
    try {
      if (op === 'scan') {
        if (!active()) return
        closePhoto()
        go('scan', { scanRequest: { id: id(), files: [file] } })
        return
      }
      if (op === 'copy' && words?.trim()) {
        await copyText(words.trim())
        toast('已复制识别文字。')
        return
      }
      if (op === 'use' && words?.trim()) {
        const text = words.trim()
        if (text.length > 64000) throw Error('文字较长，请先保留需要的部分。')
        attach({
          id: id(),
          name: '图片文字.txt',
          kind: 'file',
          text,
          size: new TextEncoder().encode(text).length,
          reuse: false,
        })
        return
      }
      const safe = source || (await imageForChat(file))
      if (!active()) return
      remember(safe)
      if (op === 'ask') attach(await asMaterial(safe))
      if (op === 'ocr') {
        if (!platform.recognizeText) throw Error('此设备尚未提供本机识字，可打开扫描工具。')
        const result = (await platform.recognizeText(new Uint8Array(await safe.arrayBuffer()))).trim()
        if (!active()) return
        if (!result) throw Error('没有找到清晰文字。请靠近拍摄，或到扫描里裁剪校正。')
        change(result)
      }
    } catch (e) {
      if (active()) error(safeError(e))
    } finally {
      if (active()) run(undefined)
    }
  }
  return (
    <Modal
      title={words !== undefined ? '核对文字' : file ? '这张照片怎么用？' : '选择图片'}
      extra="ly-photo-sheet"
      close={closePhoto}
      foot={
        words !== undefined ? (
          <>
            <button disabled={!!job} className="btn" onClick={() => change(undefined)}>
              返回照片
            </button>
            <button
              disabled={!words.trim() || !!job}
              className="btn primary"
              onClick={() => void execute('use')}
            >
              只用文字提问
            </button>
          </>
        ) : undefined
      }
    >
      {url && (
        <div className="ly-photo-frame">
          <img
            alt="准备使用的照片"
            src={url}
            onError={() => error('当前图片无法显示，请尝试 JPEG 或 PNG。')}
          />
        </div>
      )}
      {issue && (
        <p className="alert-panel" role="alert">
          {issue}
        </p>
      )}
      {words !== undefined ? (
        <div className="ly-photo-copy">
          <div className="row spread">
            <small>本机识别 · 请核实姓名和数字</small>
            <button
              className="text-btn"
              onClick={() => void execute('copy')}
              disabled={!!job || !words.trim()}
            >
              <Copy size={16} />
              复制
            </button>
          </div>
          <textarea aria-label="识别文字" value={words} onChange={(e) => change(e.target.value)} />
        </div>
      ) : (
        <>
          {file && (
            <div className="ly-photo-actions">
              <button type="button" disabled={!!job} onClick={() => void execute('ask')}>
                <MessageSquare />
                <span>
                  问这张图<small>加入对话草稿，发送后模型才能看到</small>
                </span>
                {job === 'ask' && <Spinner />}
              </button>
              {platform.recognizeText && (
                <button type="button" disabled={!!job} onClick={() => void execute('ocr')}>
                  <ScanText />
                  <span>
                    提取文字<small>本机识别，核对后复制或只发送文字</small>
                  </span>
                  {job === 'ocr' && <Spinner />}
                </button>
              )}
              <button type="button" disabled={!!job} onClick={() => void execute('scan')}>
                <FileScan />
                <span>
                  扫描成文档<small>裁剪、校正、涂抹隐私或识别表格</small>
                </span>
              </button>
            </div>
          )}
          <div className="ly-photo-tools">
            {platform.capturePage && (
              <button className="text-btn" disabled={!!job} onClick={() => void takePhoto(frame.fresh)}>
                <Camera size={18} />
                {file ? '重拍' : '再次拍照'}
              </button>
            )}
            <label>
              <ImagePlus size={18} />
              从相册选择
              <input
                type="file"
                aria-label="替换照片"
                disabled={!!job}
                accept="image/*"
                onChange={(e) => {
                  const next = e.target.files?.[0]
                  e.target.value = ''
                  if (next) presentPhoto(next, frame)
                }}
              />
            </label>
          </div>
        </>
      )}
    </Modal>
  )
}
export default function PhotoSheet() {
  const frame = usePhoto((s) => s.frame)
  return frame ? <Sheet key={frame.key} frame={frame} /> : null
}
