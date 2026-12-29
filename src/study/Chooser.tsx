import { useState, useEffect, useMemo } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { scope, safeError, when } from '../core/app'
import { Modal, Spinner, errorCaption } from '../ui/primitives'
import { suggestions, type Group, type Source } from '../materials/mentions/catalog'
import { sources, fromLocal } from './sources'
import type { StudyClip } from './types'
type Props = { select: (clips: StudyClip[]) => void; back: () => void }
export default function Chooser({ select, back }: Props) {
  const [all, store] = useState<Source[]>()
  const [owner] = useState(scope)
  const [filter, kind] = useState<Group>('全部')
  const [query, search] = useState('')
  const [issue, fail] = useState('')
  const [limit, more] = useState(36)
  const [busy, wait] = useState(false)
  const values = useMemo(() => suggestions(all || [], query, filter), [all, query, filter])
  const load = async (src: Source) => {
    if (busy) return
    fail('')
    wait(true)
    try {
      const clips = await fromLocal(src, owner)
      if (scope() === owner) {
        if (!clips.length) throw Error('这里没有可以引用的文字。')
        select(clips)
      }
    } catch (error) {
      fail(safeError(error))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    let live = true
    void sources(owner)
      .then((items) => {
        if (live) store(items)
      })
      .catch((e) => {
        if (live) fail(safeError(e))
      })
    return () => {
      live = false
    }
  }, [owner])
  return (
    <Modal
      title="从本机资料选原文"
      close={back}
      wide
      extra="ly-learn-modal"
      hint="按标题或摘要查找。选中后先在本机查看文字，作品和笔记最多读取前 12 万字符，录音只取文字稿的正文。"
    >
      <div className="form-stack">
        <div className="search-box">
          <Search size={15} />
          <input
            type="search"
            autoFocus
            placeholder="查找论文、笔记或文字稿"
            aria-label="查找制卡资料"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              more(36)
            }}
          />
        </div>
        <div className="lys-switches">
          {(['全部', '作品', '笔记', '文字稿', '回复'] as const).map((key) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => {
                kind(key)
                more(36)
              }}
            >
              {key}
            </button>
          ))}
        </div>
        {errorCaption(issue)}
        {!all && !issue && <Spinner />}
        {all && !values.length && (
          <p className="footnote">没有符合条件的本机材料。可以返回粘贴正文，或先导入文稿。</p>
        )}
        <div className="lys-docs">
          {values.slice(0, limit).map((row) => (
            <button key={row.key} onClick={() => void load(row)} disabled={busy}>
              <span>
                <strong>{row.name}</strong>
                <small>
                  {row.label} · {when(row.time)}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
        {values.length > limit && (
          <button className="text-btn" onClick={() => more((n) => n + 60)}>
            再显示一组
          </button>
        )}
      </div>
    </Modal>
  )
}
