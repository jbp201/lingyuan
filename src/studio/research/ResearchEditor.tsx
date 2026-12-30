import { SearchDialog, SourceEditor } from './SourceDialogs'
import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  CheckSquare,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  Globe,
  Library,
  ListChecks,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Sparkles,
  ClipboardList,
  Columns2,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  Button,
  Assistant,
  Dialog,
  Empty,
  useCopy,
  useStudio,
  Toolstrip,
  type EditorProps,
} from '../shared'
import { blankPaper, errorText, type Collection, type Source } from '../model'
import { decodeText, readLocalFile } from '../ingest'
import { sourceUrl, citeLabels, reference, mergeSources } from './citations'
import { ExportSources } from './ExportSources'
import { parseSources } from './exchange'
import type { ReadingSeed } from '../reading/contract'
import './research.css'
const ReviewWorkspace = lazy(() => import('../../knowledge/review/Workspace'))
const ReadingRoom = lazy(() => import('../reading'))
const ScreeningDesk = lazy(() => import('./screening'))

type Panel =
  'search' | 'paste' | 'edit' | 'delete' | 'ai' | 'notes' | 'detail' | 'export' | 'review' | 'screening'

function Status({ item }: { item: Source }) {
  return (
    <span className="lyx-cite-status">
      {item.provenance === 'local' ? '本地录入 · 待核对' : item.provenance + ' 题录'}
      {item.flag && <b>{item.flag === 'withdrawn' ? '关联撤稿信息，需复核' : '关联更正，需复核'}</b>}
    </span>
  )
}

function subtitle(item: Source): string {
  const people =
    item.authors.length > 3 ? item.authors.slice(0, 3).join('；') + ' 等' : item.authors.join('；')
  return [people, item.year, item.publication || item.publisher].filter(Boolean).join(' · ')
}

export default function ResearchEditor({ value, change, title, locator, id }: EditorProps<Collection>) {
  const { sources, style } = value
  const { start, open, openUrl, notify, save, scope } = useStudio()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [chosen, setChosen] = useState(new Set<string>())
  const [reading, read] = useState<ReadingSeed>()
  const [target, setTarget] = useState<Source | undefined>(() =>
    sources.find((s) => s.key === locator?.sourceKey),
  )
  const [panel, setPanel] = useState<Panel | undefined>(target ? 'detail' : undefined)
  const [pasted, setPasted] = useState('')
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(60)
  const pick = useRef<HTMLInputElement>(null)
  const copy = useCopy()
  const visible = useMemo(
    () =>
      sources.filter(
        (entry) =>
          (filter === 'all' ||
            (filter === 'local'
              ? entry.provenance === 'local'
              : filter === 'flagged'
                ? entry.flag
                : entry.provenance !== 'local')) &&
          [entry.title, entry.year, entry.publication, entry.doi, entry.tags, entry.notes, ...entry.authors]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      ),
    [sources, filter, query],
  )
  const selected = sources.filter((item) => chosen.has(item.key))
  const batch = selected.length ? selected : visible
  const close = () => {
    setPanel(undefined)
    setError('')
  }
  const show = (next: Panel, item?: Source) => {
    setTarget(item)
    setPanel(next)
    setError('')
  }
  const choose = (key: string) => {
    const next = new Set(chosen)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setChosen(next)
  }
  const add = (next: Source[]) => {
    const merged = mergeSources(sources, next)
    change({ ...value, sources: merged.items })
    notify('已添加 ' + (next.length - merged.skipped) + ' 条，合并重复项 ' + merged.skipped + ' 条')
    setQuery('')
    setFilter('all')
    setLimit(Math.max(60, merged.items.length))
    close()
  }
  const edit = (item: Source) => {
    if (target) {
      if (
        item.doi &&
        sources.some((s) => s.key !== item.key && s.doi?.toLowerCase() === item.doi?.toLowerCase())
      ) {
        setError('库中已有同一 DOI，请编辑已有记录。')
        return
      }
      change({ ...value, sources: sources.map((s) => (s.key === target.key ? item : s)) })
      close()
    } else add([item])
  }
  function matrix() {
    const rows = [
      [
        '题名',
        '作者',
        '年份',
        '期刊 / 出版机构',
        'DOI',
        '来源',
        '摘要',
        '标签',
        '阅读笔记',
        '研究方法',
        '主要发现',
        '局限',
      ],
      ...batch.map((item) =>
        [
          item.title,
          item.authors.join('；'),
          item.year || '',
          item.publication || item.publisher || '',
          item.doi || '',
          item.provenance === 'local' ? '待核对' : item.provenance,
          item.abstract || '',
          item.tags || '',
          item.notes || '',
          '',
          '',
          '',
        ].map((v) => (v.startsWith('=') ? "'" + v : v)),
      ),
    ]
    start(title + ' · 综述矩阵', { kind: 'sheet', active: 0, sheets: [{ name: '综述矩阵', rows }] })
  }
  function draft(body?: string) {
    const template =
      '# ' +
      title +
      ' · 文献综述\n\n## 研究问题\n\n## 相关研究\n\n' +
      batch.map((s) => (s.title || s.doi) + ' [@' + s.key + ']\n\n' + (s.notes || '')).join('\n\n') +
      '\n\n## 研究空白与展望\n'
    start(title + ' · 文献综述', {
      ...blankPaper(body || template, 'paper'),
      references: batch,
      citationStyle: style,
    })
  }
  return (
    <div className="lyx-surface">
      <Toolstrip>
        <Button tone="primary" icon={Globe} onClick={() => show('search')}>
          检索文献
        </Button>
        <Button icon={Upload} onClick={() => pick.current?.click()}>
          导入
        </Button>
        <Button icon={ClipboardPaste} onClick={() => show('paste')}>
          粘贴题录
        </Button>
        <Button icon={Plus} onClick={() => show('edit')}>
          手动添加
        </Button>
        <input
          hidden
          type="file"
          accept=".bib,.bibtex,.ris,.json,.txt"
          ref={pick}
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            try {
              add(parseSources(decodeText((await readLocalFile(file)).bytes)))
            } catch (reason) {
              notify(errorText(reason), true)
            }
          }}
        />
        <span className="lyx-tool-push" />
        <select
          aria-label="引文样式"
          value={style}
          onChange={(e) => change({ ...value, style: e.target.value as Collection['style'] })}
        >
          {Object.entries(citeLabels).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </Toolstrip>
      <div className="lyx-research">
        <div className="lyx-cite-main">
          {sources.length > 0 && (
            <div className="lyx-wrap">
              <label className="lyx-search lyx-flex">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="搜索文献库"
                  placeholder="题名、作者、年份、标签或笔记"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setLimit(60)
                  }}
                />
              </label>
              <select aria-label="按来源筛选" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">全部来源</option>
                <option value="local">待核对</option>
                <option value="online">联网题录</option>
                <option value="flagged">需复核</option>
              </select>
              <Button
                label="全选筛选结果"
                icon={CheckSquare}
                onClick={() => setChosen(new Set(visible.map((s) => s.key)))}
              />
              {selected.length > 0 && <Button onClick={() => setChosen(new Set())}>取消选择</Button>}
            </div>
          )}
          <div className="lyx-cite-actions" data-empty={!sources.length}>
            {sources.length > 0 && (
              <span className="lyx-muted">
                {selected.length ? '已选 ' + selected.length + ' 条' : '当前 ' + visible.length + ' 条'}
              </span>
            )}
            <Button icon={ListChecks} tone="soft" onClick={() => show('screening')}>
              文献筛选
            </Button>
            {sources.length > 0 && (
              <>
                <Button
                  icon={Copy}
                  disabled={!batch.length}
                  onClick={() => void copy(batch.map((s, i) => reference(s, style, i + 1)).join('\n'))}
                >
                  复制引文
                </Button>
                <Button icon={Download} disabled={!batch.length} onClick={() => show('export')}>
                  导出所选
                </Button>
              </>
            )}
            <Button icon={ClipboardList} tone="soft" onClick={() => show('review')}>
              综述矩阵
            </Button>
            <Button
              icon={Columns2}
              onClick={() => read({ kind: 'research', id, keys: selected.map((s) => s.key), style })}
            >
              多篇研读
            </Button>
            {sources.length > 0 && (
              <>
                <Button icon={Table2} disabled={!batch.length} onClick={matrix}>
                  快速建表
                </Button>
                <Button icon={FilePlus2} disabled={!batch.length} onClick={() => draft()}>
                  生成初稿
                </Button>
                <Button icon={Sparkles} tone="soft" disabled={!batch.length} onClick={() => show('ai')}>
                  对比精读
                </Button>
              </>
            )}
          </div>
          <div className="lyx-cite-list">
            {!visible.length && (
              <Empty icon={Library} title={sources.length ? '未找到匹配文献' : '暂无文献'}>
                {sources.length ? (
                  <Button
                    tone="outline"
                    onClick={() => {
                      setQuery('')
                      setFilter('all')
                      setLimit(60)
                    }}
                  >
                    清除筛选
                  </Button>
                ) : (
                  <p>可导入 BibTeX、RIS、CSL JSON，或粘贴 DOI。</p>
                )}
              </Empty>
            )}
            {visible.slice(0, limit).map((item) => (
              <article key={item.key} data-selected={chosen.has(item.key)}>
                <input
                  type="checkbox"
                  aria-label={'选择 ' + item.title}
                  checked={chosen.has(item.key)}
                  onChange={() => choose(item.key)}
                />
                <div className="lyx-flex">
                  <button className="lyx-cite-title" onClick={() => show('detail', item)}>
                    {item.title || item.doi}
                  </button>
                  <p>{subtitle(item)}</p>
                  <Status item={item} />
                  {item.tags && <span className="lyx-muted">　{item.tags}</span>}
                  {item.notes && <p className="lyx-truncate">{item.notes}</p>}
                  <div className="lyx-wrap">
                    <Button icon={NotebookPen} onClick={() => show('notes', item)}>
                      笔记
                    </Button>
                    <Button icon={Pencil} onClick={() => show('edit', item)}>
                      编辑
                    </Button>
                    {item.doi && item.provenance === 'local' && (
                      <Button icon={Globe} onClick={() => show('search', item)}>
                        核对 DOI
                      </Button>
                    )}
                    {sourceUrl(item) && (
                      <Button
                        label="打开来源"
                        icon={ExternalLink}
                        onClick={() => openUrl(sourceUrl(item)!)}
                      />
                    )}
                    <Button
                      label="复制引文"
                      icon={Copy}
                      onClick={() => void copy(reference(item, style, 1))}
                    />
                    <Button label="移除题录" icon={Trash2} onClick={() => show('delete', item)} />
                  </div>
                </div>
              </article>
            ))}
            {visible.length > limit && (
              <Button tone="outline" onClick={() => setLimit(limit + 60)}>
                再显示 60 条
              </Button>
            )}
          </div>
        </div>
      </div>
      <div className="lyx-foot">
        <span>本机文献库 · {sources.length} 条</span>
        <span>题录匹配不等于全文核验</span>
      </div>
      {reading && (
        <Suspense fallback={null}>
          <ReadingRoom seed={reading} close={() => read(undefined)} />
        </Suspense>
      )}
      {panel === 'screening' && (
        <Suspense
          fallback={
            <div role="status" className="lyx-busy">
              正在打开文献筛选…
            </div>
          }
        >
          <ScreeningDesk
            input={{ work: id, title, style, items: batch, chosen: !!selected.length }}
            close={close}
            read={(seed) => {
              close()
              read(seed)
            }}
          />
        </Suspense>
      )}
      {panel === 'review' && (
        <Suspense fallback={null}>
          <ReviewWorkspace
            scope={scope}
            close={close}
            seed={{ workId: id, title, items: selected, style }}
            open={(_kind, book, position) => open(book, position)}
            openUrl={openUrl}
            saveFile={(name, _mime, bytes) =>
              save(name.replace(/\.(?:docx|xlsx)$/i, ''), name.endsWith('.xlsx') ? 'xlsx' : 'docx', bytes)
            }
          />
        </Suspense>
      )}
      {panel === 'search' && <SearchDialog close={close} target={target} add={add} update={edit} />}
      {(panel === 'edit' || panel === 'notes') && (
        <SourceEditor
          close={close}
          current={target}
          save={edit}
          error={error}
          notesOnly={panel === 'notes'}
        />
      )}
      {panel === 'detail' && target && (
        <Dialog
          title="题录与摘要"
          onClose={close}
          wide
          footer={
            <>
              <Button icon={Copy} onClick={() => void copy(reference(target, style, 1))}>
                复制引文
              </Button>
              {sourceUrl(target) && (
                <Button tone="primary" icon={ExternalLink} onClick={() => openUrl(sourceUrl(target)!)}>
                  查看来源
                </Button>
              )}
            </>
          }
        >
          <div className="lyx-stack">
            <h3>{target.title || target.doi}</h3>
            <p>{subtitle(target)}</p>
            <Status item={target} />
            <p className="lyx-notice">{reference(target, style, 1)}</p>
            <div className="lyx-wrap">
              <Button
                icon={Columns2}
                tone="outline"
                onClick={() => {
                  close()
                  read({ kind: 'research', id, keys: [target.key], style })
                }}
              >
                用这条题录打开多篇研读
              </Button>
            </div>
            <h4>摘要</h4>
            <p>{target.abstract || '此条题录没有提供摘要。'}</p>
            {!!target.readings?.length && (
              <div className="lyx-wrap">
                {target.readings.map((link) => (
                  <Button
                    key={link.documentId + ':' + link.page}
                    icon={BookOpen}
                    tone="outline"
                    onClick={() => {
                      close()
                      open(link.documentId, { page: link.page })
                    }}
                  >
                    {link.title.slice(0, 28)} · 第 {link.page} 页
                  </Button>
                ))}
              </div>
            )}
            {target.notes && (
              <>
                <h4>阅读笔记</h4>
                <p style={{ whiteSpace: 'pre-wrap' }}>{target.notes}</p>
              </>
            )}
          </div>
        </Dialog>
      )}
      {panel === 'export' && <ExportSources batch={batch} title={title} style={style} close={close} />}
      {panel === 'paste' && (
        <Dialog
          title="粘贴题录"
          onClose={close}
          footer={
            <Button
              tone="primary"
              disabled={!pasted.trim()}
              onClick={() => {
                try {
                  add(parseSources(pasted))
                  setPasted('')
                } catch (e) {
                  setError(errorText(e))
                }
              }}
            >
              解析并导入
            </Button>
          }
        >
          <div className="lyx-stack">
            <p className="lyx-muted">
              支持 Zotero 的 BibTeX、RIS、CSL JSON，以及常见 Zotero 条目 JSON。纯文本请每行一条 DOI
              或引文，之后可逐条联网核对。
            </p>
            <textarea
              autoFocus
              rows={10}
              aria-label="题录内容"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            {error && <p className="lyx-error">{error}</p>}
          </div>
        </Dialog>
      )}
      {panel === 'delete' && target && (
        <Dialog
          title="移除题录"
          onClose={close}
          footer={
            <>
              <Button onClick={close}>取消</Button>
              <Button
                tone="danger"
                onClick={() => {
                  change({ ...value, sources: sources.filter((s) => s.key !== target.key) })
                  close()
                }}
              >
                移除
              </Button>
            </>
          }
        >
          <p>将移除「{target.title || target.doi}」和关联笔记。已插入其他文稿的引文副本会保留。</p>
        </Dialog>
      )}
      {panel === 'ai' && (
        <Assistant
          title="文献对比精读"
          onClose={close}
          excerpt={batch
            .map((s) =>
              ['[@' + s.key + '] ' + reference(s, style), s.abstract, s.notes].filter(Boolean).join('\n'),
            )
            .join('\n\n')}
          note="仅据提供的题录、摘要和笔记进行比较。观点后标注原始 [@引用键]，不得把未读全文写成已核验内容。"
          choices={[
            '按研究问题、样本、方法、发现和局限做对照表',
            '写一段有引文的研究现状综述',
            '列出证据不一致处与仍需查阅的原文',
          ]}
          onApply={draft}
          applyLabel="保存为综述文稿"
        />
      )}
    </div>
  )
}
