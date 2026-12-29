import { useEffect, useMemo, useState } from 'react'
import { Archive, CodeXml, FileCheck2, Plus } from 'lucide-react'
import { scope, safeError, toast } from '../core/app'
import { type FileSet, checkedFiles } from '../delivery/files'
import { type SavedTool, webFiles, defaultEntry, library, changeLibrary, liveVersion } from './storage'
import { preparePage } from '../code/preview'
import { Field, Modal, Spinner, errorCaption } from '../ui/primitives'
import { formatBytes } from '../shared/lan'
import './store.css'

function suggested(set: FileSet, entry: string) {
  const file = set.files.find((f) => f.path === entry)
  const title = file?.text.match(/<title(?:\s[^>]*)?>([^<>]{1,90})<\/title>/iu)?.[1]
  return (title || set.title.replace(/\.(zip|html?)$/iu, '') || '小工具')
    .trim()
    .replace(/\s+/gu, ' ')
    .slice(0, 58)
    .replace(/[\uD800-\uDBFF]$/u, '')
}

export default function Install({
  set,
  close,
  stored,
}: {
  set: FileSet
  close: () => void
  stored?: (id: string) => void
}) {
  const [owner] = useState(scope)
  const [entry, select] = useState(() => defaultEntry(set.files) ?? '')
  const [title, rename] = useState(() => suggested(set, entry))
  const [target, version] = useState('')
  const [items, load] = useState<SavedTool[]>()
  const [busy, wait] = useState(false)
  const [takingTime, delay] = useState(false)
  useEffect(() => {
    if (!busy) {
      delay(false)
      return
    }
    const timer = setTimeout(() => delay(true), 1100)
    return () => clearTimeout(timer)
  }, [busy])
  const [error, fail] = useState('')
  const [selected, inspect] = useState(entry)
  const html = useMemo(() => webFiles(set.files), [set])
  const size = useMemo(
    () => set.files.reduce((n, v) => n + new TextEncoder().encode(v.text).byteLength, 0),
    [set],
  )
  const previous = items?.find((t) => t.id === target)
  useEffect(() => {
    let active = true
    void library(owner)
      .then((list) => {
        if (active) load(list)
      })
      .catch((e) => {
        if (active) fail(safeError(e))
      })
    return () => {
      active = false
    }
  }, [owner])
  const commit = async () => {
    if (!items || busy || owner !== scope()) return
    wait(true)
    fail('')
    try {
      const files = checkedFiles(set.files)
      const source = files.find((f) => f.path === entry)
      if (!source || !source.text.trim()) throw Error('没有可用的 HTML 入口。')
      // Parse required local assets without executing HTML or JavaScript.
      await preparePage(source, async (path) => {
        const file = files.find((f) => f.path === path)
        if (!file) throw Error('缺少本地依赖 ' + path + '。请将页面所需的文件一起打包。')
        return file.text
      })
      const next = await changeLibrary(
        owner,
        previous
          ? { action: 'update', tool: previous, files, entry }
          : { action: 'new', title, entry, files },
      )
      if (owner !== scope() || !next) return
      close()
      stored?.(next.id)
      toast('已保存到「工具箱 → 我的小工具」 · ' + next.title + ' · 版本 ' + liveVersion(next).number)
    } catch (err) {
      if (owner === scope()) fail(safeError(err))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="加入我的小工具"
      extra="ly-pocket-install"
      close={() => {
        if (!busy) close()
      }}
      hint="保存独立的本机副本。加入时不执行代码，也不会改动原件。"
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!items || (!previous && !title.trim()) || !entry || busy}
            onClick={() => void commit()}
          >
            {busy ? <Spinner /> : previous ? <Archive size={16} /> : <Plus size={16} />}
            {busy ? '正在保存…' : previous ? '保存为新版本' : '加入工具箱'}
          </button>
        </>
      }
    >
      <div className="ly-pocket-form">
        {busy && takingTime && (
          <p role="status" className="footnote">
            正在写入本机资料。首次准备加密存储可能需要十几秒，请稍候。
          </p>
        )}
        {!!items?.length && (
          <Field label="保存方式">
            <select
              value={target}
              onChange={(e) => {
                version(e.target.value)
                fail('')
              }}
            >
              <option value="">作为新的小工具</option>
              {items.map((t) => (
                <option key={t.id} value={t.id}>
                  更新「{t.title}」
                </option>
              ))}
            </select>
          </Field>
        )}
        {!previous ? (
          <Field label="工具名称">
            <input
              aria-label="工具名称"
              maxLength={58}
              value={title}
              onChange={(e) => {
                rename(e.target.value)
                fail('')
              }}
            />
          </Field>
        ) : (
          <p className="footnote">
            将从版本 {liveVersion(previous).number} 切换至新版本。保留旧版本，可随时切回。
          </p>
        )}
        {html.length > 1 && (
          <Field label="打开时显示的页面">
            <select
              aria-label="打开时显示的页面"
              value={entry}
              onChange={(e) => {
                select(e.target.value)
                inspect(e.target.value)
              }}
            >
              {html.map((f) => (
                <option key={f.path}>{f.path}</option>
              ))}
            </select>
          </Field>
        )}
        <div className="ly-pocket-line">
          <FileCheck2 size={18} />
          <strong dir="ltr">{entry}</strong>
          <span>
            {set.files.length} 个文件 · {formatBytes(size)}
          </span>
        </div>
        <details className="ly-pocket-files">
          <summary>
            <CodeXml size={16} /> 核对源码
          </summary>
          {set.files.length > 1 && (
            <select aria-label="检查源文件" value={selected} onChange={(e) => inspect(e.target.value)}>
              {set.files.map((f) => (
                <option key={f.path}>{f.path}</option>
              ))}
            </select>
          )}
          <pre>{set.files.find((f) => f.path === selected)?.text}</pre>
        </details>
        <p className="footnote">
          使用时由灵元的隔离页面打开，不加载外部脚本和样式。不适合需要联网、登录、安装依赖或后台服务的网页。关闭后不保留页面里填写的内容。
        </p>
        {errorCaption(error)}
      </div>
    </Modal>
  )
}
