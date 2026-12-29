import { useMemo, useState, useRef } from 'react'
import { Check, Copy, FileDown, FileText, Image, MessageSquareText, QrCode, ScanText } from 'lucide-react'
import QRCode from 'qrcode'
import { go, newChat, openStudio, safeError, show, toast, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import { localStamp } from '../core/filename'
import { platform } from '../platform'
import { base64Decode } from '../shared/lan'
import { Modal, Field, Spinner, errorCaption } from '../ui/primitives'
import { clean, count, defaults, labels } from './clean'
import './utility.css'

export function TextActions({ text, name }: { text: string; name: string }) {
  const plain = () =>
    platform.saveFile(name + '-' + localStamp() + '.txt', 'text/plain', new TextEncoder().encode(text))
  return (
    <div className="row wrap lyutil-actions">
      <button
        className="btn sm"
        disabled={!text}
        onClick={() =>
          void copyText(text)
            .then(() => toast('已复制'))
            .catch(warn)
        }
      >
        <Copy size={14} />
        复制
      </button>
      <button className="btn sm" disabled={!text} onClick={() => void plain().catch(warn)}>
        <FileDown size={14} />
        另存 TXT
      </button>
      <button
        className="btn sm"
        disabled={!text.trim()}
        onClick={() => openStudio({ kind: 'document', text, title: name })}
      >
        <FileText size={14} />
        转为文稿
      </button>
      <button
        className="btn sm"
        disabled={!text.trim() || text.length > 30000}
        onClick={() => {
          newChat(text)
          show({ localOnly: true })
        }}
      >
        <MessageSquareText size={14} />
        带入对话
      </button>
    </div>
  )
}
function Tally({ text }: { text: string }) {
  const n = useMemo(() => count(text), [text])
  return (
    <div className="lyutil-tally">
      {[
        [n.chinese, '汉字'],
        [n.words, '英文词'],
        [n.total, '字符'],
        [n.nonSpace, '不含空白'],
        [n.lines, '行'],
      ].map(([v, label]) => (
        <span key={label}>
          <b>{v.toLocaleString()}</b>
          {label}
        </span>
      ))}
    </div>
  )
}
type Props = { active: boolean; close: () => void }
function Words({ active, close }: Props) {
  const [source, set] = useState('')
  const [opt, pick] = useState(defaults)
  const [edit, update] = useState<string>()
  const result = useMemo(() => clean(source, opt), [source, opt])
  const ready = edit ?? result.value
  if (!active) return null
  return (
    <Modal
      title="文字整理"
      close={close}
      extra="ly-util"
      wide
      hint="在本机查看汉字、英文词和字符数量。清理选项只影响结果，不改原文。"
      foot={
        <>
          <button className="btn" onClick={close}>
            关闭
          </button>
          <TextActions text={ready} name="文字整理" />
        </>
      }
    >
      <div className="form-stack">
        <div className="lyutil-actions lyutil-options">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={opt[key]}
                disabled={edit !== undefined}
                onChange={(e) => pick({ ...opt, [key]: e.target.checked })}
              />
              {labels[key]}
            </label>
          ))}
        </div>
        <div className="lyutil-panes">
          <div>
            <Field label="原始内容">
              <textarea
                aria-label="原始内容"
                rows={10}
                maxLength={300000}
                placeholder="粘贴需要统计或清理的文字"
                value={source}
                readOnly={edit !== undefined}
                onChange={(e) => set(e.target.value)}
              />
            </Field>
            <Tally text={source} />
          </div>
          <div>
            <Field label="结果">
              <textarea
                aria-label="整理结果"
                rows={10}
                maxLength={300000}
                value={ready}
                onChange={(e) => update(e.target.value)}
              />
            </Field>
            <Tally text={ready} />
          </div>
        </div>
        <div className="row wrap spread">
          {edit !== undefined ? (
            <>
              <small>正在手动补改结果，原文与选项暂时锁定。</small>
              <button className="text-btn" onClick={() => update(undefined)}>
                撤销手改
              </button>
            </>
          ) : (
            <small>
              去掉 {result.empty} 个空行、{result.dropped} 个重复行。重复行按清理后的内容逐字比较。
            </small>
          )}
          <button
            className="text-btn"
            disabled={!ready || source === ready}
            onClick={() => {
              set(ready)
              update(undefined)
            }}
          >
            用结果继续整理
          </button>
        </div>
        <p className="footnote">
          字符按 Unicode 码点统计，包含换行。英文词按拉丁字母 A–Z
          和内部连字符、撇号划分。不同编辑器的计数可能有差异。手动带入对话仅生成草稿，最多 3 万字符。
        </p>
      </div>
    </Modal>
  )
}
function Picture({ active, close }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [text, set] = useState('')
  const [name, source] = useState('')
  const [issue, fail] = useState('')
  const [busy, wait] = useState(false)
  const read = async (f: File) => {
    if (!platform.recognizeText || busy) return
    wait(true)
    fail('')
    try {
      const result = await platform.recognizeText(new Uint8Array(await f.arrayBuffer()))
      if (!result.trim()) throw Error('没有找到可以提取的文字，请换一张清晰图片。')
      set(result)
      source(f.name)
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  if (!active) return null
  return (
    <Modal
      title="图片识字"
      close={close}
      extra="ly-util"
      hint="选择本机图片，在设备上提取文字。请对照图片核对数字、人名和专用词。"
    >
      <div className="form-stack">
        <input
          type="file"
          hidden
          accept="image/*"
          ref={file}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void read(f)
          }}
        />
        <button
          className="btn primary"
          disabled={busy || !platform.recognizeText}
          onClick={() => file.current?.click()}
        >
          {busy ? <Spinner /> : <Image size={16} />}选择图片
        </button>
        {name && <small>当前结果来自 {name}</small>}
        {errorCaption(issue)}
        {name && (
          <>
            <Field label="识别结果">
              <textarea aria-label="识别结果" rows={9} value={text} onChange={(e) => set(e.target.value)} />
            </Field>
            <Tally text={text} />
            <TextActions name="图片识字" text={text} />
          </>
        )}
        <button className="text-btn" onClick={() => go('scan')}>
          <ScanText size={15} />
          需要校正、遮挡或转表格，打开随手扫描
        </button>
      </div>
    </Modal>
  )
}
function Code({ active, close }: Props) {
  const [text, input] = useState('')
  const [size, scale] = useState(760)
  const [ink, tone] = useState('#171b38')
  const [png, set] = useState('')
  const [issue, fail] = useState('')
  const [busy, wait] = useState(false)
  const generate = async () => {
    if (busy) return
    wait(true)
    fail('')
    try {
      const data = await QRCode.toDataURL(text, {
        margin: 4,
        width: size,
        errorCorrectionLevel: 'M',
        color: { dark: ink, light: '#ffffff' },
      })
      set(data)
    } catch {
      fail('内容过长，无法生成清晰二维码。可先精简文字再试。')
    } finally {
      wait(false)
    }
  }
  if (!active) return null
  return (
    <Modal
      title="制作二维码"
      close={close}
      extra="ly-util"
      hint="文字或链接在本机转为 PNG。扫码者可以读出完整内容，请先核对隐私和网址。"
    >
      <div className="form-stack">
        <Field label="文字或链接">
          <textarea
            aria-label="二维码内容"
            rows={4}
            maxLength={4200}
            disabled={busy}
            value={text}
            placeholder="输入一段文字或完整链接"
            onChange={(e) => {
              input(e.target.value)
              set('')
              fail('')
            }}
          />
        </Field>
        <div className="lyutil-qr-row">
          <Field label="图片边长">
            <select
              value={size}
              disabled={busy}
              onChange={(e) => {
                scale(+e.target.value)
                set('')
              }}
            >
              {[480, 760, 1200, 2048].map((n) => (
                <option key={n} value={n}>
                  {n} 像素
                </option>
              ))}
            </select>
          </Field>
          <div className="row">
            {[
              ['#171b38', '墨黑'],
              ['#343097', '靛蓝'],
              ['#005f54', '墨绿'],
            ].map(([color, label]) => (
              <button
                aria-label={label}
                title={label}
                className="lyutil-ink"
                key={color}
                disabled={busy}
                aria-pressed={color === ink}
                style={{ background: color }}
                onClick={() => {
                  tone(color)
                  set('')
                }}
              >
                {color === ink && <Check size={16} />}
              </button>
            ))}
          </div>
        </div>
        <button className="btn primary" disabled={!text.trim() || busy} onClick={() => void generate()}>
          {busy ? <Spinner /> : <QrCode size={15} />}生成二维码
        </button>
        {errorCaption(issue)}
        {png && (
          <>
            <img className="lyutil-qr" src={png} alt="生成的二维码" />
            <button
              className="btn"
              onClick={() =>
                void platform
                  .saveFile(
                    '灵元二维码-' + localStamp() + '.png',
                    'image/png',
                    base64Decode(png.split(',')[1]),
                  )
                  .catch(warn)
              }
            >
              <FileDown size={15} />
              保存到本机
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
export default function Utilities({ current, close }: { current?: string; close: () => void }) {
  return (
    <>
      <Words active={current === 'text'} close={close} />
      <Picture active={current === 'ocr'} close={close} />
      <Code active={current === 'qr'} close={close} />
    </>
  )
}
