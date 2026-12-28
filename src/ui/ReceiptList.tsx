import { useMemo, useState } from 'react'
import { Archive, CheckCheck, CheckSquare, FileText, MessageSquare, Square } from 'lucide-react'
import { scope, short, toast, warn, when } from '../core/app'
import { platform } from '../platform'
import { formatBytes } from '../shared/lan'
import { markReceived, openReceivedFile } from '../sync/coordinator'
import { inboxKey, type InboxItem } from '../sync/wire'
import { Row, Spinner } from './primitives'
import './receipt-list.css'

const tabs = ['全部', '未读', '文件', '消息'] as const
type Group = (typeof tabs)[number]
const size = (items: InboxItem[]) => items.reduce((bytes, item) => bytes + (item.size || 0), 0)
const batchLimit = 32 * 1024 * 1024
const fileLabel = (raw: string) => {
  const clean = raw
    .replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '_')
    .trim()
    .replace(/[. ]+$/, '')
  if (!clean) return '文件'
  // Leave room for the number and extension on UTF-8 filesystems.
  if (new TextEncoder().encode(clean).length <= 230 && clean.length <= 140) return clean
  const chars = Array.from(clean)
  return chars.slice(0, 32).join('') + '…' + chars.slice(-20).join('')
}

export default function ReceiptList({
  items,
  inspect,
}: {
  items: InboxItem[]
  inspect: (item: InboxItem) => void
}) {
  const [tab, group] = useState<Group>('全部')
  const [term, search] = useState('')
  const [limit, extend] = useState(12)
  const [picked, pick] = useState<Set<string>>()
  const [progress, report] = useState<number>()
  const files = items.filter((m) => m.filename)
  const unread = items.filter((m) => m.read === false)
  const rows = useMemo(() => {
    const q = term.trim().toLocaleLowerCase()
    return items.filter((m) => {
      if (
        (tab === '文件' && !m.filename) ||
        (tab === '消息' && m.filename) ||
        (tab === '未读' && m.read !== false)
      )
        return false
      return !q || [m.title, m.peer.name, m.text].some((v) => v.toLocaleLowerCase().includes(q))
    })
  }, [items, tab, term])
  const selected = picked ? rows.filter((m) => picked.has(inboxKey(m))) : []
  const bytes = size(selected)
  const working = progress !== undefined
  const reset = (next: Group) => {
    extend(12)
    group(next)
    pick(undefined)
  }
  const choose = (m: InboxItem) => {
    if (working) return
    if (!picked) {
      void markReceived([m]).catch(warn)
      inspect(m)
      return
    }
    const next = new Set(picked)
    const key = inboxKey(m)
    if (!next.delete(key)) next.add(key)
    pick(next)
  }
  const save = async () => {
    const owner = scope()
    report(0)
    try {
      const { zipSync } = await import('fflate')
      const parts: Record<string, Uint8Array> = {}
      for (const [i, item] of selected.entries()) {
        if (scope() !== owner) return
        // Number each file so duplicate names from different devices remain distinct.
        const name = String(i + 1).padStart(2, '0') + '-' + fileLabel(item.filename!)
        parts[name] = await openReceivedFile(item)
        report(i + 1)
      }
      if (scope() !== owner) return
      const stamp = new Date().toLocaleDateString('sv-SE').replaceAll('/', '-')
      await platform.saveFile(
        '灵元设备来件-' + stamp + '.zip',
        'application/zip',
        zipSync(parts, { level: 0 }),
      )
      if (scope() !== owner) return
      await markReceived(selected)
      pick(undefined)
      toast('已导出 ' + selected.length + ' 个文件，收件箱里的副本仍保留。')
    } catch (e) {
      warn(e)
    } finally {
      report(undefined)
    }
  }
  return (
    <section className="ly-receipts">
      <div className="ly-receipts-head">
        <h2 className="section-title">接收记录</h2>
        <small>
          {files.length} 个文件 · {formatBytes(size(files))}
        </small>
        {!!files.length && (
          <button
            className="text-btn"
            disabled={working}
            onClick={() => {
              if (picked) pick(undefined)
              else {
                reset('文件')
                pick(new Set())
              }
            }}
          >
            <Archive size={15} />
            {picked ? '取消选择' : '批量导出'}
          </button>
        )}
      </div>
      <input
        className="input"
        type="search"
        value={term}
        placeholder="搜索文件、留言或设备名"
        aria-label="搜索接收记录"
        disabled={working}
        onChange={(e) => {
          search(e.target.value)
          extend(12)
          if (picked) pick(new Set())
        }}
      />
      {picked ? (
        <>
          <div className="ly-receipts-head">
            <button
              className="text-btn"
              disabled={!rows.length || working}
              onClick={() => pick(new Set(selected.length === rows.length ? [] : rows.map(inboxKey)))}
            >
              {selected.length && selected.length === rows.length ? '取消全选' : '全选结果'}
            </button>
            <small>
              {selected.length} 项 · {formatBytes(bytes)}
            </small>
            <button
              className="btn primary sm"
              disabled={working || !selected.length || bytes > batchLimit}
              onClick={() => void save()}
            >
              {working ? (
                <>
                  <Spinner />
                  {progress} / {selected.length}
                </>
              ) : (
                '导出 ZIP'
              )}
            </button>
          </div>
          <p className="footnote">
            {bytes > batchLimit
              ? '超过 32 MB，请分批选择。'
              : '每批最多 32 MB。ZIP 没有设置密码，请妥善保管。'}
          </p>
        </>
      ) : (
        <div className="ly-receipts-head">
          <div role="group" aria-label="筛选接收记录">
            {tabs.map((t) => (
              <button key={t} aria-pressed={t === tab} onClick={() => reset(t)}>
                {t}
                {t === '未读' && unread.length ? ' ' + unread.length : ''}
              </button>
            ))}
          </div>
          {!!unread.length && (
            <button className="text-btn" onClick={() => void markReceived(unread).catch(warn)}>
              <CheckCheck size={15} />
              全部已读
            </button>
          )}
        </div>
      )}
      {rows.length ? (
        <div className="group-list">
          {rows.slice(0, limit).map((m) => (
            <Row
              key={inboxKey(m)}
              icon={
                picked
                  ? picked.has(inboxKey(m))
                    ? CheckSquare
                    : Square
                  : m.filename
                    ? FileText
                    : MessageSquare
              }
              title={
                <>
                  {m.read === false && <i className="ly-receipt-dot" aria-label="未读" />}
                  {m.title}
                </>
              }
              note={
                m.peer.name + ' · ' + when(m.when) + ' · ' + (m.size ? formatBytes(m.size) : short(m.text))
              }
              onClick={() => choose(m)}
            />
          ))}
        </div>
      ) : (
        <p className="footnote">
          {tab === '未读' && !term ? '接收记录已全部读完。' : '没有找到相符的接收记录。'}
        </p>
      )}
      {limit < rows.length && (
        <button className="text-btn" onClick={() => extend(limit + 30)}>
          显示更多 · 还有 {rows.length - limit} 条
        </button>
      )}
    </section>
  )
}
