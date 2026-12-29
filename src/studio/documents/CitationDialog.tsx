import { lazy, Suspense, useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import { Button, Dialog, Empty, useStudio } from '../shared'
import { citationLibrary } from '../library'
import { citeLabels, mergeSources, reference } from '../research/citations'
import { parseSources } from '../research/exchange'
import { errorText, type CitationStyle, type Paper, type Source } from '../model'

const CitationPages = lazy(() => import('../reading/CitationPages'))

export function StylePick({
  style,
  onSelect,
}: {
  style: CitationStyle
  onSelect: (v: CitationStyle) => void
}) {
  return (
    <label className="lyx-field">
      引文样式
      <select value={style} onChange={(e) => onSelect(e.target.value as CitationStyle)}>
        {Object.entries(citeLabels).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function CitationDialog({
  value,
  missing,
  close,
  onInsert,
  onStyle,
}: {
  value: Paper
  missing: string[]
  close: () => void
  onInsert: (source: Source, locator: string, missingKey: string) => void
  onStyle: (style: CitationStyle) => void
}) {
  const { scope } = useStudio()
  const [sources, setSources] = useState<Source[]>(value.references)
  const [filter, setFilter] = useState('')
  const [paste, setPaste] = useState('')
  const [locator, setLocator] = useState('')
  const [missingKey, setMissingKey] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void citationLibrary(scope)
      .then((all) => {
        if (active) setSources((rows) => mergeSources(rows, all).items)
      })
      .catch((e) => setError(errorText(e)))
    return () => {
      active = false
    }
  }, [scope])
  const matched = sources.filter((s) =>
    [s.title, ...s.authors, s.doi, s.year, s.key].join(' ').toLowerCase().includes(filter.toLowerCase()),
  )
  return (
    <Dialog title="插入引文" onClose={close} wide>
      <div className="lyx-stack">
        <StylePick style={value.citationStyle} onSelect={onStyle} />
        {value.references.some((item) => item.readings?.length) && (
          <Suspense fallback={null}>
            <CitationPages paper={value} />
          </Suspense>
        )}
        {missing.length > 0 && (
          <label className="lyx-field">
            补全缺失引文
            <select value={missingKey} onChange={(e) => setMissingKey(e.target.value)}>
              <option value="">在光标处插入新引文</option>
              {missing.map((key) => (
                <option key={key} value={key}>
                  替换所有 [@{key}] 的来源
                </option>
              ))}
            </select>
          </label>
        )}
        {!missingKey && (
          <label className="lyx-field">
            页码或章节（可选）
            <input
              value={locator}
              maxLength={60}
              onChange={(e) => setLocator(e.target.value.replaceAll(']', ''))}
              placeholder="例如 第 12 页、p. 18 或 第 3 章"
            />
          </label>
        )}
        <details className="lyx-details" open={!sources.length}>
          <summary>粘贴 BibTeX、RIS、CSL JSON 或题录</summary>
          <textarea
            value={paste}
            aria-label="粘贴题录"
            placeholder="每行一条参考文献，或粘贴题录文件内容"
            rows={4}
            onChange={(e) => setPaste(e.target.value)}
          />
          <Button
            tone="soft"
            disabled={!paste.trim()}
            onClick={() => {
              try {
                const entries = parseSources(paste)
                setSources(mergeSources(sources, entries).items)
                setPaste('')
                setError('')
              } catch (e) {
                setError(errorText(e))
              }
            }}
          >
            加入候选列表
          </Button>
        </details>
        {error && <p className="lyx-error">{error}</p>}
        <input
          type="search"
          placeholder="检索已存文献、作者、年份或 DOI"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {matched.length ? (
          <div className="lyx-outline">
            {matched.slice(0, 160).map((item) => (
              <button key={item.key} onClick={() => onInsert(item, locator.trim(), missingKey)}>
                {reference(item, value.citationStyle)}
                <small>
                  {item.provenance === 'local' ? '本地录入 · 待核对' : item.provenance}　[@{item.key}]
                </small>
              </button>
            ))}
          </div>
        ) : (
          <Empty icon={BookOpen} title="没有匹配的题录">
            <p>可粘贴资料，或先在文献库中检索并收藏。</p>
          </Empty>
        )}
      </div>
    </Dialog>
  )
}
