import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Search, X } from 'lucide-react'
import { Button, Dialog, icons, Tabs, useStudio } from './shared'
import { catalog } from './template-catalog'
import { kindNames, type AuthoringKind, type StudioContent } from './model'

const Slides = lazy(() => import('./slides/CreateDeck').then((module) => ({ default: module.DeckPreview })))
const kinds = ['document', 'sheet', 'slides', 'research'] as const
type Group = keyof typeof catalog

function Preview({ content, sample }: { content: StudioContent; sample: boolean }) {
  if (content.kind === 'slides')
    return (
      <Suspense fallback={<small role="status">正在排版…</small>}>
        <Slides deck={content} />
      </Suspense>
    )
  if (content.kind === 'document')
    return (
      <div className="lyx-mini-sheet">
        {content.text
          .split('\n')
          .filter((line) => line.trim() && !line.startsWith('| ---'))
          .slice(0, 11)
          .map((line, i) =>
            line.startsWith('#') ? (
              <strong key={i}>{line.replace(/^#+ /, '')}</strong>
            ) : (
              <p key={i}>{line.replaceAll('**', '')}</p>
            ),
          )}
      </div>
    )
  if (content.kind === 'sheet') {
    const page = content.sheets[0]
    return (
      <div className="lyx-mini-sheet">
        <strong>
          {content.sheets.length > 1 ? content.sheets.map((s) => s.name).join(' · ') : '工作表字段'}
        </strong>
        <div className="lyx-wrap">
          {page.rows[0]?.map((cell, i) => (
            <span key={i}>{cell}</span>
          ))}
        </div>
        {sample && (
          <>
            <strong>示例记录预览</strong>
            {page.rows.slice(1, 3).map((row, i) => (
              <p key={i}>
                {row
                  .filter((v) => v.trim() && !v.startsWith('='))
                  .slice(0, 4)
                  .join(' · ')}
              </p>
            ))}
          </>
        )}
        {page.message && (
          <>
            <strong>通知模板</strong>
            <p>{page.message}</p>
          </>
        )}
      </div>
    )
  }
  return (
    <div className="lyx-mini-sheet">
      <strong>空白文献库</strong>
      <p>可检索或导入题录，按文献整理证据矩阵。</p>
    </div>
  )
}

export function TemplateBrowser({ close }: { close: () => void }) {
  const [group, show] = useState<Group>('work')
  const [type, filter] = useState<AuthoringKind | 'all'>('all')
  const [query, search] = useState('')
  const [chosen, choose] = useState('')
  const [amounts, reserve] = useState<Record<string, string>>({})
  const term = query.trim().toLocaleLowerCase()
  const available = useMemo(() => {
    function find(group: Group) {
      return catalog[group].filter(
        (t) =>
          !term || [t.title, t.hint, kindNames[t.kind]].some((s) => s.toLocaleLowerCase().includes(term)),
      )
    }
    return { work: find('work'), samples: find('samples') }
  }, [term])
  const list = available[group].filter((t) => type === 'all' || type === t.kind)
  const active = list.find((item) => item.id === chosen) ?? list[0]
  const { start } = useStudio()
  const content = useMemo(() => active?.create(), [active])
  const sample = group === 'samples'
  const slots = active?.slots
  const raw = slots ? (amounts[active.id] ?? String(slots.initial)) : ''
  const count = Number(raw)
  const invalid = !!slots && (!/^\d+$/.test(raw) || count < 1 || count > slots.maximum)
  const options = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const selected = options.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  function reset() {
    filter('all')
    search('')
    choose('')
  }
  function switchGroup(value: Group) {
    if (value === group) return
    show(value)
    const matches = available[value]
    if (!matches.length) reset()
    else {
      if (type !== 'all' && !matches.some((t) => t.kind === type)) filter('all')
      choose(active && matches.some((t) => t.id === active.id) ? active.id : '')
    }
  }
  function makeCopy() {
    if (!active || !content || invalid) return
    const copy = slots ? slots.make(count) : content
    close()
    start((sample ? '示例 · ' : '') + active.title, copy)
  }
  return (
    <Dialog
      title="全部模板"
      wide
      onClose={close}
      footer={
        <>
          <span className="lyx-muted lyx-flex">{sample ? '示例只用于练习。' : '创建独立的本机副本。'}</span>
          <Button icon={ArrowRight} disabled={!content || invalid} tone="primary" onClick={makeCopy}>
            {sample ? '打开示例副本' : '使用模板'}
          </Button>
        </>
      }
    >
      <div className="lyx-stack lyx-catalog">
        <div className="lyx-catalog-actions">
          <Tabs<Group>
            label="模板分组"
            value={group}
            onChange={switchGroup}
            options={[
              ['work', '工作模板'],
              ['samples', '示例与演练'],
            ]}
          />
          <div className="lyx-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="搜索模板"
              value={query}
              placeholder="搜索模板"
              onChange={(e) => search(e.target.value)}
            />
            {query && <Button label="清除模板搜索" icon={X} onClick={() => search('')} />}
          </div>
          <select
            aria-label="按模板类型筛选"
            value={type}
            onChange={(e) => filter(e.target.value as AuthoringKind | 'all')}
          >
            <option value="all">全部类型</option>
            {kinds
              .filter((kind) => catalog[group].some((t) => t.kind === kind))
              .map((kind) => (
                <option key={kind} value={kind}>
                  {kindNames[kind]}
                </option>
              ))}
          </select>
        </div>
        {!active || !content ? (
          <div className="lyx-empty">
            <strong>当前筛选没有匹配项</strong>
            <div className="lyx-wrap">
              <Button tone="outline" onClick={reset}>
                清除筛选
              </Button>
              {term && available[sample ? 'work' : 'samples'].length > 0 && (
                <Button tone="soft" onClick={() => switchGroup(sample ? 'work' : 'samples')}>
                  {sample ? '查看工作模板' : '查看相关示例'}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="lyx-library-picker">
            <select
              className="lyx-mobile-template"
              aria-label={sample ? '选择示例' : '选择模板'}
              value={active.id}
              onChange={(e) => choose(e.target.value)}
            >
              {list.map((item) => (
                <option key={item.id} value={item.id}>
                  {kindNames[item.kind]} · {item.title}
                </option>
              ))}
            </select>
            <div
              ref={options}
              className="lyx-template-list"
              role="group"
              aria-label={sample ? '示例列表' : '模板列表'}
            >
              {list.map((item) => {
                const Icon = icons[item.kind]
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={'lyx-kind-' + item.kind}
                    aria-pressed={active.id === item.id}
                    onClick={() => choose(item.id)}
                  >
                    <Icon size={16} aria-hidden />
                    <span>{item.title}</span>
                  </button>
                )
              })}
            </div>
            <section className="lyx-template-info" aria-label="模板预览" key={group + '-' + active.id}>
              <div className="lyx-line">
                <h3>{active.title}</h3>
                <small>{kindNames[active.kind]}</small>
              </div>
              <p className="lyx-muted">{active.hint}</p>
              {slots && (
                <div className="lyx-template-rows">
                  <label>
                    明细行数
                    <input
                      type="number"
                      aria-label="明细行数"
                      inputMode="numeric"
                      aria-invalid={invalid}
                      min={1}
                      max={slots.maximum}
                      step={1}
                      value={raw}
                      onChange={(e) => reserve({ ...amounts, [active.id]: e.target.value })}
                    />
                  </label>
                  {invalid ? (
                    <small className="lyx-error" role="alert">
                      请填 1 到 {slots.maximum} 的整数。
                    </small>
                  ) : (
                    <small>
                      {count === 1 ? '第 2 行录入' : '第 2 至 ' + (count + 1) + ' 行录入'}
                      {slots.total ? '，第 ' + (count + 2) + ' 行合计' : ''}。已预留计算公式。
                    </small>
                  )}
                </div>
              )}
              <Preview content={content} sample={sample} />
            </section>
          </div>
        )}
      </div>
    </Dialog>
  )
}
