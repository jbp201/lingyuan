import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Download, Search, Star, X } from 'lucide-react'
import { go, safeError, useData } from '../core/app'
import { builtin, skillCommand, skillSearch } from '../core/skills'
import type { Skill } from '../core/types'
import { install, loadCatalog, useMarket } from '../catalog/market'
import { Modal, Spinner, IconButton, errorCaption } from './primitives'
import { SkillIcon } from './Composer'
import './composer-extras.css'

const filters = ['全部', '已收藏', '本机可用', '灵元精选'] as const
type Filter = (typeof filters)[number]

/** Selecting a role keeps the draft, attachments, model, project and current thread. */
export default function ChooseSkill({
  term,
  pick,
  close,
  touch,
}: {
  term: string
  pick: (s: Skill) => void
  close: () => void
  touch: boolean
}) {
  const [query, edit] = useState(term)
  const [filter, choose] = useState<Filter>('全部')
  const [limit, more] = useState(12)
  const [error, fail] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const favorites = useData((s) => s.favorites)
  const mine = useData((s) => s.skills)
  const { catalog, busy, error: marketError } = useMarket()
  useEffect(() => {
    void loadCatalog()
    if (!touch) {
      const frame = requestAnimationFrame(() => search.current?.focus())
      return () => cancelAnimationFrame(frame)
    }
  }, [touch])
  const local = [...builtin, ...mine]
  const existing = new Set(local.map((s) => s.id))
  const market = (catalog?.skills || []).filter((s) => !existing.has(s.id))
  const starred = new Set(favorites)
  const pool =
    filter === '灵元精选'
      ? [...mine.filter((s) => s.source === 'catalog'), ...market]
      : filter === '已收藏'
        ? local.filter((s) => starred.has(s.id))
        : filter === '本机可用'
          ? local
          : [...local, ...market]
  if (!query.trim()) pool.sort((a, b) => Number(starred.has(b.id)) - Number(starred.has(a.id)))
  const matches = skillSearch(pool, query)
  const use = (s: Skill) => {
    try {
      pick(existing.has(s.id) ? s : install(s))
    } catch (e) {
      fail(safeError(e))
    }
  }
  const reset = () => {
    more(12)
    fail('')
    list.current?.scrollTo(0, 0)
  }
  return (
    <Modal title="选择技能" close={close} extra="ly-role-search">
      <div className="ly-role-query">
        <Search size={18} />
        <input
          ref={search}
          type="search"
          value={query}
          placeholder="名称、指令或要做的事"
          aria-label="搜索技能"
          maxLength={100}
          onChange={(e) => {
            edit(e.currentTarget.value)
            reset()
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.nativeEvent.isComposing &&
              e.nativeEvent.keyCode !== 229 &&
              matches.length
            ) {
              e.preventDefault()
              const target = list.current?.querySelector<HTMLButtonElement>('button')
              if (target && existing.has(matches[0].id)) use(matches[0])
              else target?.focus()
            }
          }}
        />
        {query && (
          <IconButton
            label="清除技能搜索"
            icon={X}
            onClick={() => {
              edit('')
              reset()
              search.current?.focus()
            }}
          />
        )}
      </div>
      <div className="ly-role-filters" role="group" aria-label="技能范围">
        {filters.map((v) => (
          <button
            key={v}
            aria-pressed={v === filter}
            onClick={() => {
              choose(v)
              reset()
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {errorCaption(error || (!catalog && filter === '灵元精选' ? marketError : undefined))}
      <div className="ly-role-results" ref={list}>
        {!matches.length && (
          <p className="ly-role-empty">
            {busy && !catalog ? (
              <Spinner />
            ) : filter === '已收藏' ? (
              '这里会显示你在技能市场收藏的技能。'
            ) : (
              '没有匹配的技能，换个关键词试试。'
            )}
          </p>
        )}
        {matches.slice(0, limit).map((s) => {
          const here = existing.has(s.id)
          return (
            <button
              key={s.id}
              className="ly-role-item"
              aria-label={(here ? '使用' : '安装并使用') + ' ' + s.name}
              onClick={() => use(s)}
            >
              <SkillIcon skill={s} size={18} />
              <span>
                <strong>
                  {s.name}
                  {starred.has(s.id) && <Star size={13} fill="currentColor" aria-label="已收藏" />}
                </strong>
                <small>{s.description}</small>
                <small>
                  {s.group} · /{skillCommand(s)}
                </small>
              </span>
              {here ? (
                <ArrowUpRight size={17} />
              ) : (
                <span className="ly-role-install">
                  <Download size={15} />
                  安装并使用
                </span>
              )}
            </button>
          )
        })}
        {matches.length > limit && (
          <button className="ly-role-more" onClick={() => more((v) => v + 24)}>
            查看更多（还剩 {matches.length - limit} 个）
          </button>
        )}
      </div>
      <div className="ly-role-foot">
        <span aria-live="polite">{matches.length} 个技能</span>
        <button
          className="text-btn"
          onClick={() => {
            close()
            go('skills')
          }}
        >
          技能市场 <ArrowUpRight size={15} />
        </button>
      </div>
    </Modal>
  )
}
