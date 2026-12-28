import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Ellipsis, FolderPlus, RefreshCw, Trash2 } from 'lucide-react'
import { errorText } from '../studio/model'
import type { KnowledgeProps } from './contract'
import type { CurrentIndex } from './freshness'
import { normalize } from './terms'
import { removeTopic, saveTopic, type Topic } from './storage'
import { Dialog, ErrorLine, QueryInput, SourceIcon, sourceInfo, updateSet } from './ui'

interface TopicProps {
  api: KnowledgeProps
  initial?: Topic
  indexes: CurrentIndex[]
  close: () => void
  onSaved: (id: string) => Promise<void>
}
export function TopicDialog({ api, initial, indexes, close, onSaved }: TopicProps) {
  const [title, rename] = useState(initial?.title || '')
  const [project, assign] = useState(initial?.project || api.project || '')
  const [description, describe] = useState(initial?.description || '')
  const [ids, select] = useState(() => new Set(initial?.sourceIds || []))
  const [filter, find] = useState('')
  const [deleting, confirm] = useState(false)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const visible = indexes.filter((i) => normalize(i.source.title).includes(normalize(filter)))
  const save = async () => {
    if (busy) return
    saving(true)
    try {
      if (deleting && initial) {
        await removeTopic(api.scope, initial.id)
        await onSaved('')
      } else {
        const id = initial?.id || crypto.randomUUID()
        await saveTopic(api.scope, {
          id,
          title: title.trim(),
          project: project || undefined,
          description: description.trim(),
          created: initial?.created || Date.now(),
          updated: Date.now(),
          sourceIds: indexes.filter((i) => ids.has(i.source.id)).map((i) => i.source.id),
        })
        await onSaved(id)
      }
      close()
    } catch (e) {
      fail(errorText(e))
      saving(false)
    }
  }
  return (
    <Dialog
      title={deleting ? '删除专题' : initial ? '编辑专题' : '新建专题'}
      close={close}
      hint={deleting ? undefined : '按研究问题或工作项目组织来源，同一份材料可以用于多个专题。'}
      footer={
        <>
          {initial && !deleting && (
            <button className="icon-btn danger" aria-label="删除专题" onClick={() => confirm(true)}>
              <Trash2 size={18} />
            </button>
          )}
          <button className="btn" onClick={() => (deleting ? confirm(false) : close())}>
            取消
          </button>
          <button
            className={'btn ' + (deleting ? 'negative' : 'primary')}
            onClick={() => void save()}
            disabled={busy || (!deleting && !title.trim())}
          >
            {deleting ? '确认删除' : initial ? '保存' : '创建专题'}
          </button>
        </>
      }
    >
      <ErrorLine message={error} />
      {deleting ? (
        <p>删除「{initial?.title}」后，来源和收藏的证据都会保留在知识库中。</p>
      ) : (
        <div className="form-stack">
          <label className="field">
            <span>专题名称</span>
            <input
              value={title}
              onChange={(e) => rename(e.target.value)}
              maxLength={70}
              placeholder="例如，数字化教学中的反馈机制"
            />
          </label>
          <label className="field">
            <span>研究问题或目标</span>
            <textarea
              rows={2}
              value={description}
              maxLength={400}
              placeholder="为专题写一个简短的目标，方便稍后继续整理。"
              onChange={(e) => describe(e.target.value)}
            />
          </label>
          {!!api.projects?.length && (
            <label className="field">
              <span>关联项目</span>
              <select value={project} onChange={(e) => assign(e.target.value)}>
                <option value="">不关联项目</option>
                {api.projects.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {indexes.length > 0 && (
            <div className="stack">
              <strong>来源 · 已选 {ids.size}</strong>
              {indexes.length > 5 && (
                <QueryInput value={filter} onChange={find} placeholder="查找可用来源" />
              )}
              <div className="lyk-select-list">
                {visible.map((index) => (
                  <label key={index.source.id} className="lyk-choice">
                    <input
                      type="checkbox"
                      checked={ids.has(index.source.id)}
                      onChange={() => select((prev) => updateSet(prev, index.source.id))}
                    />
                    <SourceIcon kind={index.source.kind} />
                    <div className="row-data">
                      <strong>{index.source.title}</strong>
                      <small>{sourceInfo(index)}</small>
                    </div>
                  </label>
                ))}
                {!visible.length && <p className="lyk-placeholder">没有匹配的来源。</p>}
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}

export interface PanelProps {
  topic?: Topic
  topics: Topic[]
  indexes: CurrentIndex[]
  selected: Set<string>
  setSelected: (ids: Set<string>) => void
  choose: (id: string) => void
  edit: (initial?: Topic) => void
  inspect: (item: CurrentIndex) => void
  rebuild: (items: CurrentIndex[]) => void
  add: () => void
}

export function SourcePanel({
  topic,
  topics,
  indexes,
  selected,
  setSelected,
  choose,
  edit,
  inspect,
  rebuild,
  add,
}: PanelProps) {
  const [filter, find] = useState('')
  const [limit, show] = useState(100)
  const visible = useMemo(
    () => indexes.filter((i) => normalize(i.source.title).includes(normalize(filter))),
    [indexes, filter],
  )
  const outdated = indexes.filter((i) => i.status === 'changed')
  const fresh = visible.filter((i) => i.status === 'ready')
  const all = fresh.length > 0 && fresh.every((i) => selected.has(i.source.id))
  return (
    <div className="lyk-source-panel">
      <div className="lyk-topic">
        <div className="row spread">
          <span className="lyk-caption">我的专题</span>
          <div className="row">
            {topic && (
              <button
                className="icon-btn"
                aria-label="编辑专题"
                title="编辑专题"
                onClick={() => edit(topic)}
              >
                <Ellipsis size={18} />
              </button>
            )}
            <button className="icon-btn" aria-label="新建专题" title="新建专题" onClick={() => edit()}>
              <FolderPlus size={17} />
            </button>
          </div>
        </div>
        <div className="lyk-select">
          <select
            className="input"
            aria-label="我的专题"
            value={topic?.id || ''}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">全部来源</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </div>
        {topic?.description && (
          <p className="lyk-caption" title={topic.description}>
            {topic.description}
          </p>
        )}
      </div>
      <div className="lyk-choose">
        <div className="row spread">
          <span className="lyk-caption">
            检索范围　{selected.size} / {indexes.length}
          </span>
          <button
            className="text-btn"
            disabled={!fresh.length}
            onClick={() => {
              const ids = new Set(selected)
              for (const i of fresh)
                if (all) ids.delete(i.source.id)
                else ids.add(i.source.id)
              setSelected(ids)
            }}
          >
            {all ? '取消全选' : '全选'}
          </button>
        </div>
        {indexes.length > 5 && <QueryInput value={filter} onChange={find} placeholder="筛选来源名称" />}
        {outdated.length > 0 && (
          <button className="text-btn lyk-update" onClick={() => rebuild(outdated)}>
            <RefreshCw size={14} />
            更新 {outdated.length} 份来源
          </button>
        )}
      </div>
      <div className="lyk-source-list">
        {visible.slice(0, limit).map((item) => {
          const { source, status } = item
          return (
            <div
              key={source.id}
              className="lyk-source-row"
              data-checked={selected.has(source.id)}
              data-state={status}
            >
              <input
                type="checkbox"
                aria-label={'检索 ' + source.title}
                disabled={status !== 'ready'}
                checked={selected.has(source.id)}
                onChange={() => setSelected(updateSet(selected, source.id))}
              />
              <button onClick={() => inspect(item)} title={source.title}>
                <SourceIcon kind={source.kind} />
                <div className="row-data">
                  <strong>{source.title}</strong>
                  <small>{sourceInfo(item)}</small>
                </div>
                <ChevronRight size={14} />
              </button>
            </div>
          )
        })}
        {visible.length > limit && (
          <button className="text-btn" onClick={() => show((n) => n + 100)}>
            显示更多来源
          </button>
        )}
        {!visible.length && (
          <div className="lyk-placeholder">
            {indexes.length ? '没有匹配的来源。' : '还没有添加来源。'}
            {!indexes.length && (
              <button className="text-btn" onClick={add}>
                添加来源
              </button>
            )}
          </div>
        )}
      </div>
      <div className="lyk-rail-note">索引保存在本机，可随时移除。</div>
    </div>
  )
}
