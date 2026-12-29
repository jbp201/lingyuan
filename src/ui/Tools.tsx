import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  FolderOpen,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react'
import { show, toast, update, useUI, useData } from '../core/app'
import { platform } from '../platform'
import { IconButton, Spinner } from './primitives'
import { intake } from './Intake'
import { directory, flatDirectory, type Entry } from './tool-directory'
import { defaultLayout } from './layout'
import { HomeGlyph } from './HomeGlyph'
import { useShelf } from '../personal-tools/use-shelf'
import './toolbox.css'

const Calculator = lazy(() => import('../calculation/Desk'))
const Utilities = lazy(() => import('../toolkit/Utilities'))
const Compare = lazy(() => import('../toolkit/CompareDesk'))
const Bench = lazy(() => import('../personal-tools/Bench'))
const utility = new Set(['ocr', 'qr', 'text'])
const labels = ['全部', '常用', ...directory.map((g) => g.name)]
const norm = (s: string) => s.normalize('NFKC').toLocaleLowerCase().trim()

export default function Tools() {
  const current = useUI((s) => s.currentTool)
  const shelf = useShelf()
  const pair = useUI((s) => s.compareRequest)
  const layout = useData((s) => s.layout) || defaultLayout
  const [query, find] = useState('')
  const [group, category] = useState('全部')
  const [ran, keep] = useState(() => !!current && utility.has(current))
  const source = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLInputElement>(null)
  const hot = layout.quick
  const starred = useMemo(
    () => hot.map((key) => flatDirectory.find((t) => t.key === key)).filter((v): v is Entry => !!v),
    [hot],
  )
  const visible = useMemo(() => {
    const terms = norm(query).split(/\s+/).filter(Boolean)
    const base = flatDirectory.find((t) => t.key === 'personal')!
    const saved = shelf.rows.map((t) => ({
      ...base,
      key: 'personal/' + t.id,
      title: t.title,
      quick: false,
      desc: '打开小工具 · 本机版本 ' + t.versions.find((v) => v.id === t.current)?.number,
      open: () => show({ currentTool: 'personal/' + t.id }),
      keywords: norm(t.title + ' ' + t.versions[0].entry + ' 我的小工具 离线网页'),
    }))
    const groups =
      group === '常用'
        ? [{ name: '首页常用', items: starred }]
        : saved.length
          ? [{ name: '我的小工具', items: query ? saved : saved.slice(0, 4) }, ...directory]
          : directory
    return groups
      .filter((g) => group === '全部' || group === '常用' || group === g.name)
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (t) =>
            (t.key !== 'ocr' || !!platform.recognizeText) &&
            terms.every((word) => (t.keywords + ' ' + g.name).includes(word)),
        ),
      }))
      .filter((g) => g.items.length)
  }, [query, group, starred, shelf.rows])
  const matches = visible.flatMap((g) => g.items)
  const first = matches[0]
  const top = () => {
    if (scroll.current) scroll.current.scrollTop = 0
  }
  const choose = (key: string) => {
    category(key)
    top()
  }
  const search = (s: string) => {
    find(s)
    top()
  }
  const close = () => show({ currentTool: undefined, compareRequest: undefined })
  const launch = (item: Entry) => {
    if (utility.has(item.key)) keep(true)
    item.open()
  }
  const pin = (item: Entry) => {
    const present = hot.includes(item.key)
    if (present && hot.length === 1) return toast('首页至少保留一个常用工具，可以先加一个。', 'alert')
    if (!present && hot.length >= 8) {
      toast('常用工具已满，请先移除或替换一项。', 'alert')
      show({ activeDialog: 'layout' })
      return
    }
    update({
      layout: { ...layout, quick: present ? hot.filter((k) => k !== item.key) : hot.concat(item.key) },
    })
    toast((present ? '已从首页移除「' : '已加入首页「') + item.title + '」。')
  }
  const input = () => {
    const files = Array.from(source.current?.files || [])
    if (source.current) source.current.value = ''
    if (files.length) intake(files)
  }
  return (
    <div className="ly-toolbox" data-ly-page="tools">
      <div className="lytb-frame">
        <header className="lytb-head">
          <div>
            <h1>工具箱</h1>
            <p>按工作内容查找，或直接打开一份材料。</p>
          </div>
          <div className="row">
            <IconButton
              icon={BookOpenText}
              label="灵元使用手册"
              onClick={() => show({ activeDialog: 'manual' })}
            />
            <button className="btn primary" onClick={() => source.current?.click()}>
              <FolderOpen size={16} />
              智能打开文件
            </button>
            <input
              type="file"
              multiple
              hidden
              ref={source}
              onChange={input}
              aria-label="选择需要处理的文件"
            />
          </div>
        </header>
        <div className="lytb-control">
          <div className="lytb-search">
            <Search size={17} />
            <input
              type="search"
              placeholder="搜索工具，如字幕、对账、PDF"
              aria-label="搜索工具"
              value={query}
              onChange={(e) => search(e.target.value)}
              ref={box}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter' && first) {
                  e.preventDefault()
                  launch(first)
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  search('')
                }
              }}
            />
            {!!query && (
              <IconButton
                icon={X}
                size={15}
                label="清除工具搜索"
                onClick={() => {
                  search('')
                  box.current?.focus()
                }}
              />
            )}
          </div>
          <button
            className="btn"
            onClick={() => show({ activeDialog: 'layout' })}
            aria-label="编辑工作台布局"
          >
            <SlidersHorizontal size={15} /> <span>编辑布局</span>
          </button>
        </div>
        <nav className="lytb-nav" aria-label="按用途查找工具">
          {labels.map((label) => (
            <button
              key={label}
              aria-pressed={group === label}
              onClick={(e) => {
                choose(label)
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
              }}
            >
              {label === '常用' && <Star size={13} />}
              {label}
            </button>
          ))}
        </nav>
        <div className="lytb-scroll" ref={scroll}>
          {group === '全部' && !query && (
            <section className="lytb-hot" aria-label="我的常用工具">
              {starred.slice(0, 4).map((t) => (
                <button key={t.key} onClick={() => launch(t)} data-tone={t.tone}>
                  <HomeGlyph tool={t} />
                  <span>{t.title}</span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </section>
          )}
          {(!!query || group === '常用') && (
            <div className="lytb-found" role="status">
              <span>
                {group === '常用' && !query
                  ? '首页常用 ' + hot.length + ' / 8 · 点击星标可以移除'
                  : '找到 ' + matches.length + ' 个工具'}
              </span>
              {query && first && (
                <button className="text-btn" onClick={() => launch(first)}>
                  打开「{first.title}」<ArrowRight size={13} />
                </button>
              )}
            </div>
          )}
          {!matches.length && (
            <div className="lytb-none">
              <Search size={23} />
              <b>没有找到这个工具</b>
              <span>可换个词试试，或切换到全部分类。</span>
              <button
                className="text-btn"
                onClick={() => {
                  choose('全部')
                  if (group === '全部') search('')
                  box.current?.focus()
                }}
              >
                {group === '全部' ? '清空搜索' : '搜索全部分类'}
              </button>
            </div>
          )}
          {visible.map((g) => (
            <section className="lytb-group" key={g.name}>
              <h2>
                {g.name}
                <span>{g.items.length}</span>
              </h2>
              <div className="lytb-grid">
                {g.items.map((item) => {
                  const on = hot.includes(item.key)
                  return (
                    <div className="lytb-item" key={item.key}>
                      <button className="lytb-launch" aria-label={item.title} onClick={() => launch(item)}>
                        <span className={'tone ' + item.tone}>
                          <item.icon size={19} />
                        </span>
                        <span>
                          <b>{item.title}</b>
                          <small>{item.desc}</small>
                        </span>
                      </button>
                      {item.quick && (
                        <button
                          className="lytb-favorite"
                          onClick={() => pin(item)}
                          aria-pressed={on}
                          aria-label={(on ? '从首页移除' : '加入首页') + ' · ' + item.title}
                          title={on ? '从常用工具移除' : '加到首页常用工具'}
                        >
                          <Star size={16} fill={on ? 'currentColor' : 'none'} />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
          <p className="lytb-note">星标工具会显示在首页。最多可放 8 个，在「编辑布局」中调整顺序。</p>
        </div>
      </div>
      <Suspense fallback={<Spinner />}>
        {(ran || (!!current && utility.has(current))) && <Utilities current={current} close={close} />}
        {current === 'math' && <Calculator close={close} />}
        {current === 'compare' && <Compare key={pair?.id} initial={pair?.files} close={close} />}
        {(current === 'personal' || current?.startsWith('personal/')) && (
          <Bench key={shelf.owner + current} shelf={shelf} initial={current.split('/')[1]} close={close} />
        )}
      </Suspense>
    </div>
  )
}
