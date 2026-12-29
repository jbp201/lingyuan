import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  ArrowDownToLine,
  ArrowLeft,
  Check,
  FileArchive,
  Files,
  Folder,
  LockKeyhole,
  Share2,
  X,
} from 'lucide-react'
import { scope, safeError, useData } from '../../core/app'
import { platform } from '../../platform'
import { formatBytes } from '../../shared/lan'
import { changeEvent } from '../../studio/library'
import { fileStem } from '../../studio/model'
import { Field, IconButton, Modal, Row, Spinner, Toggle, errorCaption } from '../../ui/primitives'
import { fullTime, type Output } from '../model'
import { assemblePackage, stillCurrent } from './build'
import {
  ending,
  isFolder,
  packagePlan,
  startName,
  type BatchOptions,
  type Prepared,
  type Selection,
} from './naming'

type Props = { owner: string; outputs: Output[]; close: () => void; finish: () => void }

export default function Review({ owner, outputs, close, finish }: Props) {
  const [items, setItems] = useState<Selection[]>(() =>
    outputs.map((row) => ({ row, name: startName(row) })),
  )
  const [title, name] = useState('交付文件')
  const [opts, options] = useState<BatchOptions>({ notes: false, numbered: true, inventory: true })
  const [stage, change] = useState<Prepared>()
  const [busy, wait] = useState('')
  const [error, fail] = useState('')
  const [saved, confirm] = useState('')
  const active = useRef<AbortController | undefined>(undefined)
  const alive = useRef(true)
  const reviewing = !stage
  const planned = useMemo(() => {
    try {
      return { rows: packagePlan(items, opts) }
    } catch (e) {
      return { error: safeError(e) }
    }
  }, [items, opts])
  const filename = fileStem(title.replace(/\.zip$/iu, '')) + '.zip'
  const labels = new Set(items.map((i) => i.row.thread.id))
  const contains = (kind: string) => items.some((i) => i.row.type === 'work' && i.row.work.kind === kind)
  const privateFiles = items.filter((i) => i.row.thread.private).length
  const warnings = [
    contains('sheet') && '工作簿包含所有工作表和原有明细。',
    contains('pdf') && 'PDF 按作品保存的原文件导出，阅读批注和屏幕遮挡不会改写原页。',
    items.some((item) => item.row.type === 'files') && '网页与源码按整组打包，包含同组的其他文件。',
    privateFiles > 0 && '含 ' + privateFiles + ' 项来自仅本机的对话。请核对后妥善保管。',
  ]
    .filter(Boolean)
    .join(' ')
  const usable = () => alive.current && owner === scope()
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      active.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!stage) return
    const invalidate = () => {
      change(undefined)
      confirm('')
      fail('选中的原件已经更新，请核对并重新生成。')
    }
    function updated(event: Event) {
      const m = (event as CustomEvent<{ scope: string; id: string }>).detail
      if (m?.scope === owner && items.some((v) => v.row.type === 'work' && v.row.work.id === m.id))
        invalidate()
    }
    const detach = useData.subscribe((s, prev) => {
      if (s.threads !== prev.threads && items.some((v) => !stillCurrent(v.row))) invalidate()
    })
    window.addEventListener(changeEvent, updated)
    return () => {
      detach()
      window.removeEventListener(changeEvent, updated)
    }
  }, [stage, items, owner])
  function reset() {
    if (active.current) {
      active.current.abort()
      return
    }
    if (busy) return
    if (stage) {
      change(undefined)
      confirm('')
      fail('')
    } else close()
  }
  const move = (index: number, delta: number) => {
    const copy = [...items]
    const [v] = copy.splice(index, 1)
    copy.splice(index + delta, 0, v)
    setItems(copy)
    fail('')
  }
  const toggle = (key: keyof BatchOptions) => options((old) => ({ ...old, [key]: !old[key] }))
  const start = async () => {
    if (busy || active.current || !planned.rows || !title.trim() || !usable()) return
    const control = new AbortController()
    active.current = control
    fail('')
    wait('正在读本机文件')
    try {
      const result = await assemblePackage(owner, planned.rows, opts, control.signal, (i, label) => {
        if (usable()) wait(i + ' / ' + items.length + '　' + label)
      })
      if (usable() && !control.signal.aborted) change(result)
    } catch (e) {
      if (usable() && !control.signal.aborted) fail(safeError(e))
    } finally {
      active.current = undefined
      if (usable()) wait('')
    }
  }
  async function write(share: boolean) {
    if (!stage || !usable() || busy) return
    if (items.some((item) => !stillCurrent(item.row))) {
      change(undefined)
      fail('原消息有变化，请返回列表重新选择。')
      return
    }
    wait(share ? '正在准备系统分享' : '正在保存文件包')
    fail('')
    try {
      if (share) {
        if (privateFiles || !platform.shareFile) throw Error('请先另存到本机。')
        await platform.shareFile(filename, 'application/zip', stage.bytes)
        if (usable()) confirm('已打开系统分享面板，请在系统中确认结果。')
      } else {
        await platform.saveFile(filename, 'application/zip', stage.bytes)
        if (usable()) confirm(platform.kind === 'browser' ? '已发起下载。' : '已另存 ' + filename)
      }
    } catch (e) {
      if (
        usable() &&
        (e as { code?: string })?.code !== 'CANCELLED' &&
        !(e instanceof Error && e.name === 'AbortError')
      )
        fail(safeError(e))
    } finally {
      if (usable()) wait('')
    }
  }
  return createPortal(
    <Modal
      title={reviewing ? '整理交付文件' : '核对交付包'}
      close={reset}
      extra="ly-pack-dialog"
      hint={
        reviewing
          ? '已选 ' +
            items.length +
            ' 项，来自 ' +
            labels.size +
            ' 个对话。按当前保存的版本导出，改名和排序不改变原件。'
          : '只在本机生成，文件包未加密。保存前核对下方实际文件。'
      }
      foot={
        <>
          {reviewing ? (
            <>
              <button className="text-btn" disabled={!!busy && !active.current} onClick={reset}>
                <ArrowLeft size={16} />
                {busy ? '停止生成' : '返回选择'}
              </button>
              <button
                className="btn primary"
                disabled={!!busy || !!planned.error || !title.trim()}
                onClick={() => void start()}
              >
                {busy ? <Spinner /> : <FileArchive size={16} />}生成 ZIP
              </button>
            </>
          ) : (
            <>
              <button className="text-btn" disabled={!!busy} onClick={reset}>
                调整文件
              </button>
              {!privateFiles && platform.shareFile && (
                <button className="btn" disabled={!!busy} onClick={() => void write(true)}>
                  <Share2 size={16} />
                  系统分享
                </button>
              )}
              <button className="btn primary" disabled={!!busy} onClick={() => void write(false)}>
                <ArrowDownToLine size={16} />
                另存 ZIP
              </button>
              {saved && (
                <button className="text-btn" disabled={!!busy} onClick={finish}>
                  完成
                </button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="ly-pack-review">
        {issueText()}
        {stage ? (
          <div className="ly-pack-ready">
            <div className="ly-pack-saved">
              <FileArchive size={25} />
              <div>
                <strong>{filename}</strong>
                <small>
                  {stage.items.length} 个文件 · {formatBytes(stage.bytes.length)}
                  {opts.inventory ? ' · 含清单' : ''}
                </small>
              </div>
            </div>
            {warnings && <p className="footnote">{warnings}</p>}
            {contains('slides') && (
              <p className="footnote">{opts.notes ? 'PPT 已保留讲者备注。' : 'PPT 已去掉讲者备注。'}</p>
            )}
            <ul>
              {stage.items.map((item) => (
                <li key={item.path}>
                  <span dir="ltr">{item.path}</span>
                  <small>{formatBytes(item.bytes)}</small>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <Field label="压缩包名称" hint={title.trim() ? filename : '请填写名称。'}>
              <input
                aria-label="压缩包名称"
                maxLength={100}
                value={title}
                disabled={!!busy}
                onChange={(e) => name(e.target.value)}
              />
            </Field>
            <div className="ly-pack-options">
              <Row title="按顺序编号" note="重名会自动补上序号，可在下方预览文件名。">
                <Toggle
                  label="按顺序编号"
                  disabled={!!busy}
                  value={opts.numbered}
                  onChange={() => toggle('numbered')}
                />
              </Row>
              <Row title="附文件清单" note="只列包内路径、大小和 SHA-256，不写入对话名称或账号。">
                <Toggle
                  label="附文件清单"
                  disabled={!!busy}
                  value={opts.inventory}
                  onChange={() => toggle('inventory')}
                />
              </Row>
              {contains('slides') && (
                <Row title="保留讲者备注" note="默认只保留演示页面。">
                  <Toggle
                    label="保留讲者备注"
                    value={opts.notes}
                    disabled={!!busy}
                    onChange={() => toggle('notes')}
                  />
                </Row>
              )}
            </div>
            {warnings && <p className="footnote">{warnings}</p>}
            <ol className="ly-pack-items">
              {items.map(({ row, name }, i) => {
                const group = isFolder(row)
                const path = planned.rows?.[i]
                return (
                  <li key={row.key}>
                    <div className="ly-pack-item-title">
                      <span>{i + 1}</span>
                      {row.thread.private && <LockKeyhole size={14} />}
                      <strong title={row.thread.title}>{row.thread.title}</strong>
                      <small>{row.at ? fullTime(row.at) : '本机作品'}</small>
                    </div>
                    <div className="ly-pack-name">
                      {group ? <Folder size={17} /> : <Files size={17} />}
                      <input
                        aria-label={'第 ' + (i + 1) + ' 项名称'}
                        value={name}
                        maxLength={110}
                        disabled={!!busy}
                        onChange={(e) => {
                          const value = e.target.value
                          setItems((list) =>
                            list.map((entry, k) => (i === k ? { ...entry, name: value } : entry)),
                          )
                          fail('')
                        }}
                      />
                      <span>{group ? '目录' : ending(row)}</span>
                      <IconButton
                        label={'上移第 ' + (i + 1) + ' 项'}
                        icon={ArrowUp}
                        size={15}
                        disabled={!!busy || i === 0}
                        onClick={() => move(i, -1)}
                      />
                      <IconButton
                        label={'下移第 ' + (i + 1) + ' 项'}
                        icon={ArrowDown}
                        size={15}
                        disabled={!!busy || i === items.length - 1}
                        onClick={() => move(i, 1)}
                      />
                      <IconButton
                        label={'移除第 ' + (i + 1) + ' 项'}
                        icon={X}
                        size={15}
                        disabled={!!busy || items.length === 1}
                        onClick={() => setItems(items.filter((_, k) => i !== k))}
                      />
                    </div>
                    {path &&
                      (group ? (
                        <details>
                          <summary>
                            {path.name} / {path.paths.length} 个文件
                          </summary>
                          <ul>
                            {path.paths.map((f) => (
                              <li key={f} dir="ltr">
                                {f}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : (
                        <small dir="ltr">{path.name}</small>
                      ))}
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </div>
    </Modal>,
    document.body,
  )

  function issueText() {
    return (
      <div role="status" className="ly-pack-status">
        {!!busy && (
          <span>
            <Spinner />
            {busy}
          </span>
        )}
        {!!saved && !busy && (
          <span>
            <Check size={17} />
            {saved}
          </span>
        )}
        {errorCaption(error || planned.error)}
      </div>
    )
  }
}
