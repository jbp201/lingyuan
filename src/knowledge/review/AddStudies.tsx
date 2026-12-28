import { useEffect, useMemo, useRef, useState } from 'react'
import { FileUp, Plus } from 'lucide-react'
import type { StudioSummary } from '../../studio/contract'
import { flushStudioItem, listStudioItems, loadWork } from '../../studio/library'
import { decodeText, readLocalFile } from '../../studio/ingest'
import { errorText } from '../../studio/model'
import { parseSources } from '../../studio/research/exchange'
import { sources } from '../storage'
import { availability } from '../freshness'
import { Dialog, ErrorLine, QueryInput, updateSet } from '../ui'
import { candidate, material, sameItem, type Candidate, type Review, type WorkspaceProps } from './model'

type Mode = 'records' | 'materials' | 'paste'
interface Props {
  api: WorkspaceProps
  review: Review
  submit: (items: Candidate[]) => void
  close: () => void
}
export function AddStudies({ api, review, submit, close }: Props) {
  const [mode, choose] = useState<Mode>('records')
  const [works, setWorks] = useState<StudioSummary[]>([])
  const [work, pick] = useState('')
  const [records, set] = useState<Candidate[]>([])
  const [query, filter] = useState('')
  const [selected, check] = useState(new Set<number>())
  const [limit, more] = useState(80)
  const [input, edit] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const reset = () => {
    check(new Set())
    filter('')
    more(80)
    fail('')
    set([])
  }
  useEffect(() => {
    let alive = true
    void listStudioItems(api.scope)
      .then((list) => {
        if (!alive) return
        const valid = list.filter((w) => w.kind === 'research' || w.kind === 'document')
        setWorks(valid)
        pick(api.seed?.workId || valid.find((i) => i.kind === 'research')?.id || valid[0]?.id || '')
        if (!valid.length && !api.seed) choose('materials')
      })
      .catch((e) => alive && fail(errorText(e)))
    return () => {
      alive = false
    }
  }, [api.scope])
  useEffect(() => {
    reset()
    let alive = true
    wait(true)
    const load = async () => {
      if (mode === 'materials') {
        const all = await sources(api.scope)
        const live = await availability(api.scope, all, api.notes || [])
        return live
          .filter((i) => i.status === 'ready' && i.source.kind !== 'research')
          .map((i) => material(i.source))
      }
      if (mode === 'paste' || !work) return []
      await flushStudioItem(work, api.scope)
      const item = await loadWork(work, api.scope)
      const c = item.content
      if (c.kind !== 'research' && c.kind !== 'document') return []
      const entries = c.kind === 'research' ? c.sources : c.references
      return entries.map((s) => candidate(s, work, item.title, c.kind))
    }
    void load()
      .then((result) => alive && set(result))
      .catch((e) => alive && fail(errorText(e)))
      .finally(() => {
        if (alive) wait(false)
      })
    return () => {
      alive = false
    }
  }, [work, mode, api.scope, api.notes])
  const candidates = useMemo(
    () =>
      records.map((item, i) => ({
        item,
        i,
        exists: review.rows.some((row) => sameItem(row, item)),
      })),
    [records, review.rows],
  )
  const visible = candidates.filter(({ item }) =>
    [item.label, ...(item.source?.authors || []), item.source?.year, item.source?.doi]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const available = visible.filter((c) => !c.exists)
  const all = available.length > 0 && available.every((c) => selected.has(c.i))
  const parse = (text: string) => {
    try {
      reset()
      const imported = parseSources(text).map((s) => candidate(s))
      if (!imported.length) throw new Error('请选择有有效题名或 DOI 的文献。')
      set(imported)
      edit('')
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <Dialog
      title="加入综述矩阵"
      hint="按出处、DOI 或题名与首位作者等字段识别重复记录。已有提取内容会保留。"
      wide
      close={close}
      footer={
        <>
          <span className="lyr-caption flex-1">已选 {selected.size} 项</span>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!selected.size || busy}
            onClick={() => {
              try {
                submit(records.filter((_, i) => selected.has(i)))
              } catch (e) {
                fail(errorText(e))
              }
            }}
          >
            <Plus size={16} />
            加入矩阵
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="switch-tabs">
          {(['records', 'materials', 'paste'] as const).map((k) => (
            <button key={k} data-active={mode === k} onClick={() => choose(k)}>
              {{ records: '题录与文稿', materials: '知识库来源', paste: '本机导入' }[k]}
            </button>
          ))}
        </div>
        {mode === 'records' && (
          <select
            className="input"
            aria-label="选择题录来源"
            value={work}
            onChange={(e) => pick(e.target.value)}
          >
            {!works.length && <option value="">还没有文献库或文稿</option>}
            {works.map((w) => (
              <option key={w.id} value={w.id}>
                {w.kind === 'research' ? '文献库' : '文稿'} · {w.title}
              </option>
            ))}
          </select>
        )}
        {mode === 'materials' && (
          <p className="lyr-caption">
            只显示可检索的本机来源。笔记和文件作为资料保留，不会按标题自动编造作者或期刊。
          </p>
        )}
        {mode === 'paste' && (
          <>
            <input
              ref={file}
              hidden
              type="file"
              accept=".bib,.bibtex,.ris,.json,.txt"
              onChange={async (e) => {
                const entry = e.target.files?.[0]
                e.target.value = ''
                if (!entry) return
                try {
                  parse(decodeText((await readLocalFile(entry)).bytes))
                } catch (e) {
                  fail(errorText(e))
                }
              }}
            />
            <div className="row wrap">
              <button className="btn" onClick={() => file.current?.click()}>
                <FileUp size={15} />
                选择题录文件
              </button>
              <span className="lyr-caption">支持 Zotero 常用的 RIS、BibTeX 与 CSL JSON。</span>
            </div>
            <textarea
              className="input"
              rows={3}
              value={input}
              placeholder="也可粘贴题录或 DOI"
              onChange={(e) => edit(e.target.value)}
            />
            {input.trim() && (
              <button className="btn" onClick={() => parse(input)}>
                解析并预览
              </button>
            )}
          </>
        )}
        <ErrorLine message={error} />
        {records.length > 4 && (
          <QueryInput value={query} onChange={filter} placeholder="筛选题名、作者或 DOI" />
        )}
        <div className="row spread">
          <span className="lyr-caption">
            {busy ? '正在读取…' : visible.length + ' 条 · ' + available.length + ' 条可加入'}
          </span>
          <button
            className="text-btn"
            disabled={!available.length}
            onClick={() => {
              const next = new Set(selected)
              for (const c of available)
                if (all) next.delete(c.i)
                else next.add(c.i)
              check(next)
            }}
          >
            {all ? '取消全选' : '全选当前列表'}
          </button>
        </div>
        <div className="lyr-source-list">
          {visible.slice(0, limit).map(({ item, i, exists }) => (
            <label key={i} data-used={exists}>
              <input
                type="checkbox"
                checked={selected.has(i)}
                disabled={exists}
                onChange={() => check((old) => updateSet(old, i))}
              />
              <div className="row-data">
                <strong title={item.label}>{item.label}</strong>
                <small>
                  {exists
                    ? '已加入'
                    : item.source
                      ? [item.source.authors.join('、'), item.source.year, item.source.doi]
                          .filter(Boolean)
                          .join(' · ') || '待核对题录'
                      : '本机资料 · ' + item.material?.count + ' 段'}
                </small>
              </div>
            </label>
          ))}
          {visible.length > limit && (
            <button className="text-btn" onClick={() => more((n) => n + 80)}>
              显示更多
            </button>
          )}
          {!busy && !visible.length && mode !== 'paste' && (
            <p className="lyr-empty">这里暂时没有可加入的条目，请更换来源或从本机导入。</p>
          )}
        </div>
      </div>
    </Dialog>
  )
}
