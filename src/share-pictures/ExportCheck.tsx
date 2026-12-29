import { useEffect, useRef, useState } from 'react'
import { Copy, Download, FileArchive, Share2, ShieldCheck } from 'lucide-react'
import { Modal, Spinner } from '../ui/primitives'
import { scope } from '../core/app'
import { parsePages } from '../scan/ranges'
import { canCopy, canShare, handoff, saveZip } from './delivery'
import { linkLabels, type LinkStyle } from './model'
import type { ImagePage } from './usePicture'

type Operation = 'save' | 'zip' | 'share' | 'copy'
export function ExportCheck({
  owner,
  image,
  links,
  questions,
  close,
  exported,
}: {
  owner: string
  image: ImagePage
  links: LinkStyle
  questions: number
  close: () => void
  exported: () => void
}) {
  const { gallery, covers, index } = image
  const { stats, layout } = gallery
  const total = layout.pages.length
  const [range, setRange] = useState('1-' + total)
  const [checked, confirm] = useState(false)
  const [busy, wait] = useState('')
  const [locked, lock] = useState(false)
  const [note, notice] = useState('')
  const controller = useRef<AbortController | undefined>(undefined)
  const parsed = parsePages(range, total, total)
  const copy = canCopy(),
    share = canShare(image)
  const markedHere = covers.filter((c) => c.page === index).length
  useEffect(
    () => () => {
      controller.current?.abort()
      controller.current = undefined
    },
    [],
  )
  async function send(action: Operation) {
    if (controller.current || (!checked && (action === 'copy' || action === 'share'))) return
    const active = new AbortController()
    controller.current = active
    const live = () => controller.current === active && scope() === owner
    const step = (text: string, system = false) => {
      if (live()) {
        wait(text)
        lock(system)
      }
    }
    notice('')
    try {
      step(
        action === 'zip' ? '准备本机打包' : action === 'copy' ? '复制图片' : '请在系统窗口中操作',
        action !== 'zip',
      )
      const message =
        action === 'zip'
          ? await saveZip(
              image,
              parsed.pages.map((n) => n - 1),
              owner,
              active.signal,
              step,
            )
          : await handoff(image, owner, active.signal, action)
      if (live()) {
        notice(message)
        if ((action === 'zip' && parsed.pages.length === total) || (action === 'save' && total === 1))
          exported()
      }
    } catch (e) {
      if (live()) {
        const cancelled =
          active.signal.aborted ||
          (e instanceof Error &&
            (e.name === 'AbortError' || ('code' in e && e.code === 'CANCELLED') || /取消/.test(e.message)))
        notice(
          cancelled
            ? '已取消，成图仍然保留。'
            : action === 'copy'
              ? '无法复制当前图片。请另存 PNG 后使用。'
              : action === 'zip' && e instanceof Error && e.message.includes('64 MB')
                ? e.message
                : '操作未完成，请检查保存位置或可用空间。',
        )
      }
    } finally {
      if (live()) {
        controller.current = undefined
        wait('')
        lock(false)
      }
    }
  }
  function dismiss() {
    if (!controller.current) close()
    else if (!locked) controller.current.abort()
  }
  return (
    <Modal
      title="外发前核对"
      extra="lypic-modal lypic-check"
      close={dismiss}
      foot={
        <>
          {(note || busy) && (
            <span className="lypic-feedback" role="status">
              {busy && <Spinner />}
              {busy || note}
            </span>
          )}
          <button className="btn" disabled={locked} onClick={dismiss}>
            {busy ? '停止打包' : '返回成图'}
          </button>
        </>
      }
    >
      <div className="lypic-summary">
        <span>
          <ShieldCheck size={18} />
          <b>本机成图 · {total} 张</b>
        </span>
        <p>
          {gallery.count} 条摘录{questions ? '，含 ' + questions + ' 条提问' : '，不含提问'}。文字遮盖{' '}
          {stats.masks} 处，画框 {covers.length} 处。
        </p>
        <p>
          {linkLabels[links]}。
          {links === 'path' ? '公开路径仍可能含身份信息，请逐一检查。' : '查询参数和片段均已移除。'}
        </p>
      </div>
      <p className="lypic-help">
        自动遮盖可能遗漏。请逐张核对姓名、单位、账号、联系方式、地址和代码里的私有内容。需要补遮时可返回画框。
      </p>
      <div className="lypic-shipping-row">
        <span>
          第 {index + 1} 张{markedHere ? ' · ' + markedHere + ' 个画框' : ''}
        </span>
        <button className="btn primary" disabled={!!busy} onClick={() => void send('save')}>
          <Download size={15} />
          保存当前 PNG
        </button>
      </div>
      {total > 1 && (
        <div className="lypic-zip">
          <label>
            打包图片编号
            <input
              type="text"
              aria-label="打包图片编号"
              className="lypic-field"
              value={range}
              maxLength={780}
              onChange={(e) => setRange(e.target.value)}
              disabled={!!busy}
            />
          </label>
          <button
            className="btn"
            disabled={!!busy || !!parsed.error || !parsed.pages.length}
            onClick={() => void send('zip')}
          >
            <FileArchive size={15} />
            保存 ZIP · {parsed.pages.length} 张
          </button>
          <small>{parsed.error || '可填页码范围，例如 1-3 或 1,3。压缩包只含所选 PNG。'}</small>
        </div>
      )}
      {(copy || share) && (
        <div className="lypic-outbound">
          <label className="lypic-checkbox">
            <input
              type="checkbox"
              checked={checked}
              disabled={!!busy}
              onChange={(e) => confirm(e.target.checked)}
            />
            我已核对第 {index + 1} 张，确认可以复制或分享。
          </label>
          <div className="lypic-actions">
            {copy && (
              <button className="btn" disabled={!checked || !!busy} onClick={() => void send('copy')}>
                <Copy size={15} />
                复制当前图
              </button>
            )}
            {share && (
              <button className="btn" disabled={!checked || !!busy} onClick={() => void send('share')}>
                <Share2 size={15} />
                系统分享当前图
              </button>
            )}
          </div>
        </div>
      )}
      <p className="lypic-help">
        {share
          ? '系统分享仅打开系统面板，接收方由你选择。'
          : '此设备没有可用的系统分享面板，可另存 PNG 后手动发送。'}
        原消息不会改动。
      </p>
    </Modal>
  )
}
