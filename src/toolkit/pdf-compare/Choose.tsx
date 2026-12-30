import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, FileInput, LibraryBig, ShieldCheck } from 'lucide-react'
import { scope, safeError } from '../../core/app'
import { Modal, Spinner, errorCaption } from '../../ui/primitives'
import type { StudioSummary } from '../../studio/contract'
import { MB, type FileLimit, type Sources, type Source } from './model'

export function Library({
  owner,
  close,
  select,
  cap,
}: {
  owner: string
  close: () => void
  select: (file: File) => void
  cap: FileLimit
}) {
  const [items, fill] = useState<StudioSummary[]>()
  const [needle, query] = useState('')
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const live = useRef(true)
  useEffect(() => {
    let current = true
    live.current = true
    void import('../../studio/library')
      .then(async ({ listStudioItems }) => {
        if (!current || owner !== scope()) return
        const list = await listStudioItems(owner)
        if (current && owner === scope()) fill(list.filter((i) => i.kind === 'pdf'))
      })
      .catch((e) => {
        if (current && owner === scope()) report(safeError(e))
      })
    return () => {
      current = false
      live.current = false
    }
  }, [owner])
  const filtered = useMemo(
    () => items?.filter((i) => i.title.toLowerCase().includes(needle.trim().toLowerCase())),
    [items, needle],
  )
  async function read(item: StudioSummary) {
    if (busy || !live.current || scope() !== owner) return
    wait(true)
    report('')
    try {
      const { loadAttachment } = await import('../../studio/library')
      if (!live.current || scope() !== owner) return
      const bytes = await loadAttachment(item.id, owner)
      if (!live.current || scope() !== owner) return
      if (bytes.length > cap.single) throw Error('本机 PDF 超过 50 MB，请先提取部分页面。')
      select(
        new File([Uint8Array.from(bytes)], item.title.replace(/\.pdf$/i, '') + '.pdf', {
          type: 'application/pdf',
        }),
      )
    } catch (e) {
      if (live.current && scope() === owner) report(safeError(e))
    } finally {
      if (live.current) wait(false)
    }
  }
  return (
    <Modal
      title="从科研办公选择 PDF"
      close={close}
      extra="lypc"
      hint="只读取所选作品的原始 PDF。灵元内另存的批注、笔记和 OCR 文字不进入对照。"
    >
      <div className="form-stack">
        <input
          className="input"
          type="search"
          placeholder="查找 PDF 作品"
          aria-label="查找 PDF 作品"
          value={needle}
          onChange={(e) => query(e.target.value)}
        />
        {errorCaption(error)}
        {((!items && !error) || busy) && <Spinner />}
        {filtered && !filtered.length && <p>当前作品库里未找到相应的 PDF。</p>}
        {filtered?.slice(0, 80).map((item) => (
          <button className="lypc-item" key={item.id} disabled={busy} onClick={() => void read(item)}>
            <strong>{item.title}</strong>
            <small>{new Date(item.updatedAt).toLocaleString('zh-CN')}</small>
          </button>
        ))}
        {filtered && filtered.length > 80 && <small>已显示前 80 份，请用标题缩小范围。</small>}
      </div>
    </Modal>
  )
}

function FileCard({
  source,
  old,
  update,
  pick,
}: {
  source: Source
  old: boolean
  update: (s: Source) => void
  pick: () => void
}) {
  const label = old ? '旧版' : '新版'
  const input = useRef<HTMLInputElement>(null)
  const choose = (file?: File) => {
    if (file) update({ file, range: '' })
  }
  const f = source.file
  return (
    <section
      data-old={old}
      className="lypc-file"
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer.files.length === 1) choose(e.dataTransfer.files[0])
      }}
    >
      <div className="lypc-line">
        <b>
          <i aria-hidden>{old ? 'A' : 'B'}</i>
          {label}
        </b>
        {f && (
          <button className="text-btn" onClick={() => update({ range: '' })}>
            移除
          </button>
        )}
      </div>
      <div className="lypc-source" title={f?.name}>
        <strong>{f?.name || '选择' + label + ' PDF'}</strong>
        <small>
          {f ? Math.max(0.01, f.size / MB).toFixed(2) + ' MB' : '选取本机文件，也可拖入一份 PDF'}
        </small>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept="application/pdf,.pdf"
        aria-label={label + ' PDF 文件'}
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <div className="lypc-links">
        <button
          className="btn sm"
          aria-label={'选择' + label + '文件'}
          onClick={() => input.current?.click()}
        >
          <FileInput size={15} />
          {f ? '换文件' : '选文件'}
        </button>
        <button className="text-btn" aria-label={'从科研办公选择' + label} onClick={pick}>
          <LibraryBig size={15} />
          科研办公
        </button>
      </div>
      <label className="lypc-range">
        <span>页码</span>
        <input
          className="input"
          aria-label={label + '页码'}
          value={source.range}
          maxLength={1500}
          placeholder="全部页面"
          onChange={(e) => update({ ...source, range: e.target.value })}
        />
      </label>
    </section>
  )
}

export default function Choose({
  sources,
  update,
  busy,
  pick,
  cap,
  linked,
  example,
}: {
  sources: Sources
  update: (s: Sources) => void
  busy: boolean
  pick: (i: 0 | 1) => void
  cap: FileLimit
  linked: boolean
  example: () => void
}) {
  return (
    <fieldset disabled={busy} className="lypc-start">
      <div className="lypc-inputs">
        <FileCard old source={sources[0]} update={(s) => update([s, sources[1]])} pick={() => pick(0)} />
        <button
          className="lypc-icon"
          aria-label="交换新旧版本"
          onClick={() => update([sources[1], sources[0]])}
        >
          <ArrowLeftRight size={18} />
        </button>
        <FileCard
          old={false}
          source={sources[1]}
          update={(s) => update([sources[0], s])}
          pick={() => pick(1)}
        />
      </div>
      <div className="lypc-hint">
        <ShieldCheck size={17} />
        <div>
          <b>仅在本机核对，原文件保持不变</b>
          {linked && <p>已带入在文字对照中选择的 PDF 原文件，手改文字保留在原处。</p>}
          <details>
            <summary>范围与核对说明</summary>
            <p>
              页码从第 1 张开始，可填 1-8,12。范围会去重并升序排列。单份最多 50 MB，合计 {cap.bytes / MB}{' '}
              MB，每份可选 {cap.pages} 页。
            </p>
            <p>扫描页可核对画面。这里不做文字识别，不能核验签名、隐藏对象或批注内容。</p>
            {!sources[0].file && !sources[1].file && (
              <button className="text-btn" onClick={example}>
                试用示例
              </button>
            )}
          </details>
        </div>
      </div>
    </fieldset>
  )
}
