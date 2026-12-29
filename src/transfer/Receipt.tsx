import { ArrowUpRight, CheckCircle2, CircleAlert, FileDown, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { Receipt, ReceiptLine, TransferProps } from './contracts'
import { Icon } from './Picker'
import { dateStamp, encode, errText, receiptText, sizeText } from './shared'

export function Completion({
  api,
  receipt,
  again,
}: {
  api: TransferProps
  receipt: Receipt
  again: () => void
}) {
  const [status, message] = useState('')
  const [busy, wait] = useState(false)
  const restored = receipt.task === 'restore'
  const success = receipt.lines.filter((item) => item.ok).length
  const failed = receipt.lines.length - success
  const partial = !!failed || receipt.cancelled
  const title = receipt.cancelled
    ? '恢复已停止'
    : restored
      ? failed
        ? success
          ? '部分恢复完成'
          : '未能恢复'
        : '恢复完成'
      : '成果包已保存'
  const save = async () => {
    wait(true)
    try {
      await api.saveFile(
        '灵元收据-' + dateStamp() + '.txt',
        'text/plain;charset=utf-8',
        encode('\uFEFF' + receiptText(receipt)),
      )
      message('已保存文本收据。')
    } catch (e) {
      message(errText(e))
    } finally {
      wait(false)
    }
  }
  const available = (item: ReceiptLine) =>
    item.kind === 'note'
      ? api.openNote
      : item.kind === 'board'
        ? api.openBoard
        : item.kind === 'reading'
          ? api.openReading
          : api.openStudio
  const open = (item: ReceiptLine) => {
    if (!item.id) return
    if (item.kind === 'note') api.openNote?.(item.id)
    else if (item.kind === 'board') api.openBoard?.({ itemId: item.id })
    else if (item.kind === 'reading') api.openReading?.(item.id)
    else api.openStudio?.({ itemId: item.id, kind: item.kind })
  }
  return (
    <div className="lypack-receipt">
      <div className="lypack-result" data-partial={partial}>
        <span>{partial ? <CircleAlert size={28} /> : <CheckCircle2 size={28} />}</span>
        <div>
          <h2>{title}</h2>
          <p>
            {receipt.filename} · {sizeText(receipt.bytes)}
          </p>
        </div>
      </div>
      <div className="lypack-totals">
        <strong>
          {success} 项{restored ? '已恢复' : '作品'}
        </strong>
        {receipt.files && <span>{receipt.files} 份成果文件及目录清单</span>}
        {!!failed && <span className="danger">{failed} 项未成功</span>}
        <span>{new Date(receipt.finished).toLocaleString('zh-CN')}</span>
      </div>
      {receipt.warnings.map((warning, index) => (
        <p key={index} className="lypack-note">
          {warning}
        </p>
      ))}
      <div className="lypack-rows">
        {receipt.lines.map((item, i) => (
          <div className="lypack-line" key={i}>
            <Icon kind={item.kind} />
            <div className="flex-1">
              <strong>{item.title}</strong>
              <p className={item.ok ? 'lypack-caption' : 'danger'}>{item.message}</p>
            </div>
            {item.id && available(item) && (
              <button className="text-btn" onClick={() => open(item)}>
                打开
                <ArrowUpRight size={15} />
              </button>
            )}
          </div>
        ))}
      </div>
      {status && (
        <p className="lypack-caption" role="status">
          {status}
        </p>
      )}
      <div className="row wrap end">
        <button className="btn" disabled={busy} onClick={() => void save()}>
          <FileDown size={16} />
          保存收据
        </button>
        <button className="btn primary" onClick={again}>
          <RotateCcw size={15} />
          继续整理
        </button>
      </div>
    </div>
  )
}
