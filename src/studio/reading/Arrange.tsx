import { useState } from 'react'
import { Check, BookOpenCheck } from 'lucide-react'
import { Button, Dialog } from '../shared'
import { useRoom } from './context'
import { arrangeClips, location, newTopic, roles, type Clip, type Role } from './model'

export function Arrange({ items }: { items: Clip[] }) {
  const { study, store, show, status } = useRoom()
  const [destination, pick] = useState('')
  const [role, asRole] = useState<Role | ''>('')
  const [title, name] = useState('')
  const [limit, more] = useState(20)
  const fresh = destination === '+'
  const duplicate = study.topics.some((t) => t.title === title.trim())
  const count = items.filter(
    (c) => (destination && destination !== c.topic) || (role && role !== c.role),
  ).length
  const topics = new Map(study.topics.map((t) => [t.id, t]))
  const titles = new Map(study.files.map((f) => [f.id, f.title]))
  const close = () => show()
  function assign() {
    const topic = fresh ? newTopic(title.trim()) : topics.get(destination)
    const ids = new Set(items.map((c) => c.id))
    store.update((s) => arrangeClips(s, ids, topic, role || undefined))
    store.saveSoon()
    status(`已整理 ${count} 条笔记。已勾选的笔记仍会纳入本次写作。`)
    close()
  }
  function start() {
    const item = items[0]
    if (!item) return
    show({
      kind: 'capture',
      from: {
        existing: item,
        file: item.file,
        page: item.page,
        queue: { ids: items.map((c) => c.id), index: 0 },
      },
    })
  }
  return (
    <Dialog
      title={`整理所选 · ${items.length} 条`}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button
            icon={Check}
            tone="primary"
            disabled={!count || (fresh && (!title.trim() || duplicate))}
            onClick={assign}
          >
            应用到 {count} 条
          </Button>
        </>
      }
    >
      <div className="lyrd-form lyx-stack">
        <div className="lyx-line lyrd-wrap">
          <strong>按写作顺序逐条对照原页</strong>
          <Button icon={BookOpenCheck} tone="soft" disabled={!!destination || !!role} onClick={start}>
            逐条核对
          </Button>
        </div>
        <div className="lyrd-fields">
          <label className="lyx-field">
            移动到主题
            <select value={destination} onChange={(e) => pick(e.target.value)}>
              <option value="">保持原主题</option>
              {study.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
              <option value="+">新建主题…</option>
            </select>
          </label>
          <label className="lyx-field">
            设置写作用途
            <select value={role} onChange={(e) => asRole(e.target.value as Role | '')}>
              <option value="">保持原用途</option>
              {Object.entries(roles).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {fresh && (
          <>
            <label className="lyx-field">
              新主题名称
              <input maxLength={80} value={title} onChange={(e) => name(e.target.value)} />
            </label>
            {duplicate && (
              <p role="alert" className="lyrd-issue">
                此主题已存在，请直接选取。
              </p>
            )}
          </>
        )}
        <p className="lyrd-tip">
          {destination || role ? '请先应用或清空分类修改，再逐条核对。' : ''}
          分类不会修改原句、观点或人工核对标记。所有勾选项将一起处理，请先核对下方清单。
        </p>
        <div className="lyrd-list lyrd-compact-list">
          {items.slice(0, limit).map((item, i) => (
            <article key={item.id}>
              <strong>
                {i + 1} · {titles.get(item.file) ?? item.title} · {location(item)}
              </strong>
              <small>
                {topics.get(item.topic)?.title} · {roles[item.role]}
              </small>
              <p>{(item.quote?.text || item.unplaced || item.note || '框选记录').slice(0, 120)}</p>
            </article>
          ))}
        </div>
        {items.length > limit && <Button onClick={() => more(limit + 20)}>显示更多</Button>}
      </div>
    </Dialog>
  )
}
