import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  LibraryBig,
  ArrowRight,
  BookOpenText,
  FileSearch,
  LoaderCircle,
  NotebookPen,
  Plus,
} from 'lucide-react'
import { errorText } from '../studio/model'
import type { KnowledgeHit, KnowledgeProps, KnowledgeSource } from './contract'
import { AddSources, type SourcePicker, type SourceTab } from './AddSources'
import { EvidenceDesk, type EvidenceDraft } from './EvidenceDesk'
import { maxSelections, sourceLocator } from './evidence'
import type { CurrentIndex } from './freshness'
import { Annotate, Reader, Result, type HitActions } from './Passages'
import { Start } from './Start'
import { SearchBar, type View } from './SearchBar'
import { pin, unpin, type Evidence, type Topic } from './storage'
import { normalize, queryHighlights, similarityTerms } from './terms'
import { SourcePanel, TopicDialog, type PanelProps } from './Topics'
import { currentHit, Dialog, ErrorLine } from './ui'
import { useLibrary } from './use-library'
import { emptySearch, useResults, type SearchState } from './use-results'
import './knowledge.css'
import { resumeReview } from './review/return-point'
const ReviewWorkspace = lazy(() => import('./review/Workspace'))

export type { KnowledgeHit, KnowledgeProps, KnowledgeSource } from './contract'

type Layer =
  | { type: 'add'; picker: SourcePicker }
  | { type: 'topic'; topic?: Topic }
  | { type: 'panel' | 'desk' | 'review' }
  | { type: 'reader'; id: string; start?: KnowledgeHit }
  | { type: 'memo'; hit: KnowledgeHit; deleting?: boolean }

interface Resume {
  scope: string
  topicId: string
  view: View
  savedFilter: string
  omitted: Set<string>
  request: SearchState
  diverse: boolean
  selections: KnowledgeHit[]
  draft: EvidenceDraft
  desk: boolean
}
// Returning from a chat, an exported work or an original goes through a fresh
// mount. Keep only this session's selection, and revalidate it against the index.
let returnPoint: Resume | undefined
let accountSession = 0
if (typeof window !== 'undefined')
  window.addEventListener('lingyuan:scope-leave', () => {
    ++accountSession
    returnPoint = undefined
  })
const blank: EvidenceDraft = { prompt: '', answer: '' }

export default function Knowledge(props: KnowledgeProps) {
  return <Workspace key={props.scope} api={props} />
}

function Workspace({ api }: { api: KnowledgeProps }) {
  const { scope, notes } = api
  const { library, loaded, checked, error, setError, reload, reloadCards } = useLibrary(scope, notes)
  const { indexes, topics, cards } = library
  const [session] = useState(() => accountSession)
  const [resume] = useState(() => (returnPoint?.scope === scope ? returnPoint : undefined))
  const [topicId, choose] = useState(resume?.topicId || '')
  const [omitted, omit] = useState(() => resume?.omitted || new Set<string>())
  const [view, tab] = useState<View>(resume?.view || 'search')
  const [request, search] = useState<SearchState>(resume?.request || emptySearch)
  const [savedFilter, filter] = useState(resume?.savedFilter || '')
  const [diverse, diversify] = useState(resume?.diverse ?? false)
  const [limit, more] = useState(12)
  const [layer, show] = useState<Layer | undefined>(() =>
    resumeReview(scope) ? { type: 'review' } : resume?.desk ? { type: 'desk' } : undefined,
  )
  const [selections, select] = useState<KnowledgeHit[]>(resume?.selections || [])
  const [draft, edit] = useState<EvidenceDraft>(resume?.draft || blank)
  const desk = layer?.type === 'desk'
  useLayoutEffect(() => {
    if (session !== accountSession) return
    returnPoint = { scope, view, topicId, savedFilter, omitted, diverse, request, selections, draft, desk }
  }, [scope, session, view, topicId, savedFilter, omitted, diverse, request, selections, draft, desk])
  const feed = useRef<HTMLDivElement>(null)
  const topic = topics.find((t) => t.id === topicId)
  const byId = useMemo(() => new Map(indexes.map((item) => [item.source.id, item])), [indexes])
  const within = useMemo(() => {
    if (!topic) return indexes
    const ids = new Set(topic.sourceIds)
    return indexes.filter((i) => ids.has(i.source.id))
  }, [topic, indexes])
  const included = useMemo(
    () => within.filter((i) => i.status === 'ready' && !omitted.has(i.source.id)),
    [within, omitted],
  )
  const selected = useMemo(() => new Set(included.map((i) => i.source.id)), [included])
  const saved = useMemo(() => new Map(cards.map((c) => [c.hit.id, c])), [cards])
  const relevant = useMemo(() => {
    const ids = new Set(within.map((i) => i.source.id))
    return cards.filter((c) => ids.has(c.hit.source.id))
  }, [cards, within])
  const savedHits = useMemo(() => {
    const needle = normalize(savedFilter)
    return relevant
      .filter(
        ({ hit, memo }) =>
          !needle || normalize([hit.source.title, hit.label, hit.quote, memo].join(' ')).includes(needle),
      )
      .map((card) => card.hit)
  }, [savedFilter, relevant])
  const tray = useMemo(
    () => selections.filter((h) => currentHit(h, byId.get(h.source.id))),
    [byId, selections],
  )
  const ids = useMemo(() => new Set(tray.map((h) => h.id)), [tray])
  const {
    hits,
    pending,
    error: searchError,
    more: hasMore,
  } = useResults(scope, notes, included, request, diverse, limit, view === 'saved')
  const results = view === 'saved' ? savedHits.slice(0, limit) : hits
  const terms = useMemo(
    () => queryHighlights(view === 'saved' ? savedFilter : request.query),
    [request, view, savedFilter],
  )
  const freshSelection = selections.length === tray.length
  useEffect(() => {
    if (!checked || freshSelection) return
    select(tray)
    edit((prev) => ({ ...prev, answer: '' }))
    setError('原件已更新或被移除，已从本次提问中移除对应摘录。')
    if (layer?.type === 'desk') show(undefined)
  }, [checked, freshSelection, tray, layer, setError])
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = 0
    more(12)
  }, [topicId, view, request, omitted, diverse, savedFilter])
  const close = () => show(undefined)
  const add = (tab: SourceTab = 'works') =>
    show({
      type: 'add',
      picker: { tab: tab === 'works' && !library.works.length && notes.length ? 'notes' : tab },
    })
  const rebuild = (items: CurrentIndex[]) => show({ type: 'add', picker: { tab: 'works', rebuild: items } })
  const switchTopic = (id: string) => {
    if (id !== topicId) {
      select([])
      edit(blank)
    }
    choose(id)
    omit(new Set())
    filter('')
    search(emptySearch)
  }
  const original = (source: KnowledgeSource, hit?: KnowledgeHit) => {
    if (source.kind === 'note') api.openNote(source.originId)
    else api.openStudio({ kind: source.kind, itemId: source.originId, locator: hit && sourceLocator(hit) })
  }
  const save = async (card: Evidence) => {
    await pin(scope, card)
    await reloadCards()
  }
  const bookmark = async (hit: KnowledgeHit) => {
    try {
      const card = saved.get(hit.id)
      if (!card) {
        await save({ hit, memo: '', created: Date.now(), updated: Date.now() })
        return
      }
      if (card.memo) {
        show({ type: 'memo', hit, deleting: true })
        return
      }
      await unpin(scope, hit.id)
      await reloadCards()
    } catch (e) {
      setError(errorText(e))
    }
  }
  const actions: HitActions = {
    original,
    saved,
    selected: ids,
    active: (hit) => currentHit(hit, byId.get(hit.source.id)),
    inspect: (hit) => show({ type: 'reader', id: hit.source.id, start: hit }),
    similar: (hit) => {
      const query = similarityTerms(hit.quote)
      if (!query) {
        setError('这段文字缺少可提取的关键词，请尝试手动检索。')
        return
      }
      tab('search')
      search({ query, similar: { id: hit.id, title: hit.source.title } })
      close()
    },
    bookmark: (hit) => void bookmark(hit),
    annotate: (hit) => show({ type: 'memo', hit }),
    collect: (hit) => {
      if (!ids.has(hit.id) && tray.length >= maxSelections) {
        setError('一次最多选 10 条证据，请先整理或移除其中几条。')
        close()
        return
      }
      edit((prev) => ({ ...prev, answer: '' }))
      select(ids.has(hit.id) ? tray.filter((h) => h.id !== hit.id) : [...tray, hit])
    },
  }
  const panel: PanelProps = {
    indexes: within,
    topic,
    topics,
    selected,
    choose: switchTopic,
    rebuild,
    add: () => add(),
    setSelected: (next) =>
      omit(
        new Set(
          within.filter((i) => i.status === 'ready' && !next.has(i.source.id)).map((i) => i.source.id),
        ),
      ),
    edit: (topic) => show({ type: 'topic', topic }),
    inspect: (item) => show({ type: 'reader', id: item.source.id }),
  }
  const reader = layer?.type === 'reader' ? byId.get(layer.id) : undefined
  const count = within.reduce((sum, i) => sum + (selected.has(i.source.id) ? i.source.count : 0), 0)
  const empty = !indexes.length && !topics.length
  const savedView = view === 'saved'
  const submitted = request.similar || request.query
  const noResults = () => {
    if (savedView)
      return savedFilter ? '没有命中的收藏或批注。' : '在片段右侧点收藏，稍后可以在这里继续整理或添加批注。'
    if (!within.length) return '当前专题还没有来源。'
    if (!included.length) return '请勾选至少一份可检索的来源，或更新变动过的原件。'
    return request.similar
      ? '没有找到其他共享关键词的段落。'
      : '没有找到相关段落，试试更短的关键词，或去掉限定条件。'
  }
  return (
    <section className="lyk-shell">
      <header className="lyk-head">
        <h1>知识库</h1>
        <div className="row">
          <button
            className="btn lyk-review-open"
            aria-label="综述工作台"
            title="综述工作台"
            onClick={() => show({ type: 'review' })}
          >
            <LibraryBig size={16} />
            综述
          </button>
          <button className="btn" onClick={() => api.openNote()}>
            <NotebookPen size={16} />
            笔记
          </button>
          {!empty && (
            <button className="btn primary" onClick={() => add()}>
              <Plus size={17} />
              添加来源
            </button>
          )}
        </div>
      </header>
      <ErrorLine message={error} clear={() => setError('')} />
      {!loaded ? (
        <div className="loading">
          <LoaderCircle size={22} className="spin" />
          正在读取知识库
        </div>
      ) : !checked ? (
        <div className="lyk-placeholder">
          <p>本次未能核对来源，已保留当前选择。</p>
          <button
            className="btn"
            onClick={() => {
              setError('')
              void reload()
            }}
          >
            重新读取知识库
          </button>
        </div>
      ) : empty ? (
        <Start add={add} />
      ) : (
        <div className="lyk-work">
          <aside className="lyk-rail">
            <SourcePanel {...panel} />
          </aside>
          <section className="lyk-desk">
            <SearchBar
              view={view}
              tab={tab}
              request={request}
              search={search}
              savedFilter={savedFilter}
              filter={filter}
              matchCount={savedHits.length}
              savedCount={relevant.length}
              topic={topic?.title}
              panel={() => show({ type: 'panel' })}
              count={count}
              sourceCount={selected.size}
              diverse={diverse}
              diversify={diversify}
            />
            <div className="lyk-feed" ref={feed}>
              <ErrorLine message={searchError} />
              {pending ? (
                <div className="lyk-progress" role="status">
                  <LoaderCircle className="spin" size={20} />
                  正在检索本机索引
                </div>
              ) : results.length ? (
                <>
                  {!savedView && !submitted && (
                    <div className="lyk-recent">
                      <BookOpenText size={15} />
                      最近添加
                    </div>
                  )}
                  {results.map((hit) => (
                    <Result key={hit.id} hit={hit} actions={actions} terms={terms} />
                  ))}
                  {(savedView ? savedHits.length > limit : hasMore) && (
                    <button
                      className="btn lyk-more"
                      onClick={() => more((n) => (savedView || !submitted ? n + 12 : Math.min(80, n + 12)))}
                    >
                      加载更多
                    </button>
                  )}
                </>
              ) : (
                <div className="lyk-placeholder">
                  <FileSearch size={26} strokeWidth={1.6} />
                  <p>{noResults()}</p>
                  {!within.length && (
                    <button className="btn sm" onClick={() => add()}>
                      添加来源
                    </button>
                  )}
                </div>
              )}
            </div>
            {!!tray.length && (
              <div className="lyk-tray">
                <div className="lyk-picked">
                  <strong>已选 {tray.length} 条证据</strong>
                  <button
                    className="text-btn"
                    onClick={() => {
                      select([])
                      edit(blank)
                    }}
                  >
                    清空
                  </button>
                </div>
                <button className="btn primary" onClick={() => show({ type: 'desk' })}>
                  整理与提问 <ArrowRight size={15} />
                </button>
              </div>
            )}
          </section>
        </div>
      )}
      {layer?.type === 'review' && (
        <Suspense fallback={null}>
          <ReviewWorkspace
            scope={scope}
            notes={api.notes}
            picks={tray}
            close={close}
            saveFile={api.saveFile}
            open={(kind, itemId, locator) => api.openStudio({ kind, itemId, locator })}
            openNote={(id) => api.openNote(id)}
            openUrl={api.openUrl}
          />
        </Suspense>
      )}
      {layer?.type === 'add' && (
        <AddSources
          api={api}
          picker={layer.picker}
          library={library}
          topic={topic}
          close={close}
          refresh={reload}
        />
      )}
      {layer?.type === 'topic' && (
        <TopicDialog
          api={api}
          initial={layer.topic}
          indexes={indexes}
          close={close}
          onSaved={async (id) => {
            await reload()
            switchTopic(id)
          }}
        />
      )}
      {layer?.type === 'panel' && (
        <Dialog
          title="专题与检索范围"
          close={close}
          footer={
            <button className="btn primary" onClick={close}>
              完成
            </button>
          }
        >
          <SourcePanel {...panel} />
        </Dialog>
      )}
      {layer?.type === 'reader' && reader && (
        <Reader
          scope={scope}
          index={reader}
          start={layer.start}
          terms={terms}
          actions={actions}
          openUrl={api.openUrl}
          rebuild={() => rebuild([reader])}
          close={close}
          refresh={reload}
        />
      )}
      {layer?.type === 'memo' && (
        <Annotate
          hit={layer.hit}
          card={saved.get(layer.hit.id)}
          deleting={layer.deleting}
          save={save}
          close={close}
          remove={async () => {
            await unpin(scope, layer.hit.id)
            await reloadCards()
          }}
        />
      )}
      {layer?.type === 'desk' && checked && !!tray.length && freshSelection && (
        <EvidenceDesk
          api={api}
          hits={tray}
          draft={draft}
          edit={edit}
          actions={actions}
          title={topic?.title || (!request.similar && request.query) || '证据摘录'}
          project={topic?.project || api.project}
          close={close}
        />
      )}
    </section>
  )
}
