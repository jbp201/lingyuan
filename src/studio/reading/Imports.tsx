import { useMemo, useState } from 'react'
import { Check, LoaderCircle, Search } from 'lucide-react'
import { Button, Dialog } from '../shared'
import { annotations, importAnnotations } from './capture'
import { useRoom } from './context'
import { maxClips } from './model'
import { useReader } from './usePage'
import { useTask } from './useTask'

export function Imports({ file, page }: { file: string; page: number }) {
  const { readers, study, show, status, store, openOriginal, switchTab } = useRoom()
  const info = useReader(readers, file)
  const reader = info?.reader
  const [chosen, set] = useState(new Set<string>())
  const [query, find] = useState('')
  const [topic, assign] = useState(study.topic)
  const [limit, more] = useState(32)
  const { progress, busy, error, run, stop, fail } = useTask()
  const entries = useMemo(
    () =>
      reader
        ? annotations(reader.notes).sort((a, b) => Number(b.page === page) - Number(a.page === page))
        : [],
    [reader, page],
  )
  const current = new Set(
    study.clips.filter((c) => c.file === file && c.stamp === reader?.stamp).map((c) => c.imported),
  )
  const visible = entries.filter((row) =>
    [row.page, row.note, row.quote].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const close = () => {
    if (busy) stop()
    else show()
  }
  function select(key: string) {
    const next = new Set(chosen)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    set(next)
  }
  function add() {
    if (!reader || !chosen.size) return
    if (chosen.size + study.clips.length > maxClips) {
      fail(`工作集最多 ${maxClips} 条笔记，请分组导入。`)
      return
    }
    void run('正在定位', async (signal, step) => {
      const rows = entries.filter((entry) => chosen.has(entry.key)).sort((a, b) => a.page - b.page)
      const clips = await importAnnotations(reader, rows, topic, signal, (n) =>
        step(`正在比对第 ${n} / ${rows.length} 条`),
      )
      if (signal.aborted) return
      store.update((s) => ({ ...s, topic, clips: [...s.clips, ...clips] }))
      store.saveSoon()
      const unresolved = clips.filter((c) => c.unplaced).length
      status(
        `已加入 ${clips.length} 条笔记。${unresolved ? unresolved + ' 条旧摘录未能唯一定位。' : ''}原句须人工核对后使用。`,
      )
      show()
      switchTab('notebook')
    })
  }
  return (
    <Dialog
      title="带入 PDF 摘注"
      wide
      onClose={close}
      footer={
        <>
          {(error || info?.error) && (
            <p className="lyrd-issue" role="alert">
              {error || info?.error}
            </p>
          )}
          {busy ? (
            <>
              <span role="status" className="lyrd-progress">
                <LoaderCircle className="lyx-spin" size={16} />
                {progress}
              </span>
              <Button onClick={stop}>停止</Button>
            </>
          ) : (
            <>
              <Button onClick={close}>取消</Button>
              <Button tone="primary" icon={Check} disabled={!chosen.size || !reader} onClick={add}>
                带入 {chosen.size} 条
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lyrd-form lyx-stack" inert={busy}>
        {!info && <p>读取已有摘注…</p>}
        {reader && (
          <>
            <strong>{reader.title}</strong>
            <p className="lyrd-tip">
              只复制选中的文字和框选位置，不复制截图。原 PDF
              中的页笔记和批注归入个人观点。旧摘录只有唯一匹配时才定位，仍需人工核对。
            </p>
            {!entries.length ? (
              <>
                <p>尚无单篇阅读器摘注。可以回到原件做批注，或在研读窗直接摘录。</p>
                <Button tone="soft" onClick={() => openOriginal(file, { page })}>
                  在单篇阅读器中打开
                </Button>
              </>
            ) : (
              <>
                <label className="lyx-field">
                  加入主题
                  <select value={topic} onChange={(e) => assign(e.target.value)}>
                    {study.topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="lyrd-search">
                  <Search size={16} />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => {
                      find(e.target.value)
                      more(32)
                    }}
                    placeholder="页码、旧摘录或批注"
                  />
                </label>
                <div className="lyx-wrap">
                  <Button
                    tone="outline"
                    onClick={() =>
                      set(new Set(visible.filter((r) => !current.has(r.key)).map((r) => r.key)))
                    }
                  >
                    勾选未导入项
                  </Button>
                  <Button onClick={() => set(new Set())}>清空</Button>
                  <small>已导入的记录可手动勾选生成新副本。</small>
                </div>
                <div className="lyrd-list">
                  {visible.slice(0, limit).map((entry) => (
                    <label key={entry.key}>
                      <input
                        type="checkbox"
                        checked={chosen.has(entry.key)}
                        onChange={() => select(entry.key)}
                      />
                      <span>
                        <strong>
                          第 {entry.page} 页 · {entry.type}
                          {entry.page === page && ' · 当前页'}
                          {current.has(entry.key) && ' · 已有副本'}
                        </strong>
                        {entry.quote && <span>{entry.quote}</span>}
                        {entry.note && <small>个人记录　{entry.note}</small>}
                      </span>
                    </label>
                  ))}
                </div>
                {!visible.length && <p className="lyx-muted">没有匹配的摘注。</p>}
                {visible.length > limit && <Button onClick={() => more(limit + 32)}>显示更多</Button>}
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
