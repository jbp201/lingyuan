import { useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  PanelLeft,
  RotateCcw,
  Smartphone,
  X,
} from 'lucide-react'
import { data, show, toast, update } from '../core/app'
import type { HomeMode, Layout } from '../core/types'
import { defaultLayout, modes, preset, shortcuts, toolIds } from './layout'
import { pages } from './navigation'
import { IconButton, Modal, Toggle } from './primitives'
import './layout-panel.css'

const areas = [
  ['quick', '常用工具', LayoutGrid],
  ['side', '桌面侧栏', PanelLeft],
  ['tabs', '手机底栏', Smartphone],
] as const
type Area = (typeof areas)[number][0]
const maximum = { quick: 8, side: 9, tabs: 2 }
const minimum = { quick: 1, side: 1, tabs: 1 }
const hints = {
  quick: '首页显示 1 至 8 个工具，点击下方候选项来增减。',
  side: '点灵元标志回工作台。任务中心和工具箱始终保留，其他页面可在此固定。',
  tabs: '对话、任务、我的固定显示。选 1 到 2 个常用入口。点已选项可替换，再点下方同一工具可移除。',
}
const valid = (s: Layout) => areas.every(([k]) => s[k].length <= maximum[k] && s[k].length >= minimum[k])
export default function LayoutPanel() {
  const [item, set] = useState(() => data().layout || defaultLayout)
  const [tab, change] = useState<Area>('quick')
  const [selected, choose] = useState<number>()
  const list = item[tab] as string[]
  const pool =
    tab === 'quick'
      ? shortcuts
      : toolIds
          .filter((k) => tab !== 'side' || k !== 'tools' || list.includes(k))
          .map((k) => ({ key: k as string, title: pages[k][0], icon: pages[k][1] }))
  const alter = (values: string[]) => {
    if (values.length > maximum[tab]) return
    set({ ...item, [tab]: values })
  }
  const toggle = (key: string) => {
    if (list.includes(key)) {
      alter(list.filter((k) => k !== key))
      choose(undefined)
      return
    }
    if (selected !== undefined) {
      alter(list.map((k, i) => (i === selected ? key : k)))
      choose(undefined)
      return
    }
    if (list.length === maximum[tab]) {
      alter([...list.slice(0, -1), key])
      choose(undefined)
      return
    }
    alter([...list, key])
  }
  const move = (from: number, to: number) => {
    const result = [...list]
    result.splice(to, 0, ...result.splice(from, 1))
    choose(to)
    alter(result)
  }
  const close = () => show({ activeDialog: undefined })
  const save = () => {
    if (!valid(item)) return
    update({ layout: item })
    close()
    toast('工作台布局已保存。')
  }
  return (
    <Modal
      title="我的工作台"
      hint="按使用场景选择一套入口，再换成自己最常用的工具。"
      close={close}
      extra="ly-layout"
      foot={
        <>
          <button
            className="btn"
            onClick={() => {
              set(defaultLayout)
              choose(undefined)
            }}
          >
            <RotateCcw size={14} />
            恢复默认
          </button>
          <button className="btn primary" disabled={!valid(item)} onClick={save}>
            保存布局
          </button>
        </>
      }
    >
      <div className="ly-layout-presets">
        {(Object.keys(modes) as HomeMode[]).map((k) => (
          <button
            key={k}
            aria-pressed={item.preset === k}
            onClick={() => {
              set({ ...preset(k), showRecent: item.showRecent, showAgenda: item.showAgenda })
              choose(undefined)
            }}
          >
            <span>{modes[k].name}</span>
            <i>
              {modes[k].quick.slice(0, 3).map((key) => {
                const tool = shortcuts.find((s) => s.key === key)!
                const Icon = tool.icon
                return <Icon key={key} size={13} />
              })}
            </i>
          </button>
        ))}
      </div>
      <div className="ly-layout-tabs">
        {areas.map(([key, title, Icon]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              change(key)
              choose(undefined)
            }}
          >
            <Icon size={14} />
            {title}
          </button>
        ))}
      </div>
      <p className="footnote">{hints[tab]}</p>
      <div className="ly-layout-order">
        {list.map((k, i) => {
          const tool = pool.find((v) => v.key === k)
          if (!tool) return null
          const Icon = tool.icon
          return (
            <button
              key={k}
              aria-pressed={selected === i}
              onClick={() => choose(i === selected ? undefined : i)}
              title={'替换' + tool.title}
            >
              <Icon size={14} />
              {tool.title}
            </button>
          )
        })}
        {!list.length && <span>请从下方选择工具</span>}
      </div>
      <div className="ly-layout-edit">
        {selected === undefined || !list[selected] ? (
          <span>点上方的工具可以替换或排序</span>
        ) : (
          <>
            <span>替换「{pool.find((t) => t.key === list[selected])?.title}」或调整顺序</span>
            <IconButton
              icon={ChevronLeft}
              label="前移"
              disabled={selected === 0}
              onClick={() => move(selected, selected - 1)}
            />
            <IconButton
              icon={ChevronRight}
              label="后移"
              disabled={selected === list.length - 1}
              onClick={() => move(selected, selected + 1)}
            />
            <IconButton icon={X} label="移除入口" onClick={() => toggle(list[selected])} />
          </>
        )}
      </div>
      <div className="ly-layout-options">
        {pool.map(({ key, title, icon: Icon }) => (
          <button key={key} aria-pressed={list.includes(key)} onClick={() => toggle(key)}>
            <Icon size={15} />
            <span>{title}</span>
            {list.includes(key) && <Check size={14} />}
          </button>
        ))}
      </div>
      {areas.some(([k]) => item[k].length < minimum[k]) && (
        <p className="alert-panel">
          {areas
            .filter(([k]) => item[k].length < minimum[k])
            .map(([, label]) => label)
            .join('、')}
          的入口尚未选齐。
        </p>
      )}
      <div className="ly-layout-optional">
        <span>首页显示今天的安排</span>
        <Toggle
          value={item.showAgenda}
          label="首页显示今天的安排"
          onChange={(showAgenda) => set({ ...item, showAgenda })}
        />
        <span>首页显示最近打开的内容</span>
        <Toggle
          value={item.showRecent}
          label="首页显示最近打开的内容"
          onChange={(showRecent) => set({ ...item, showRecent })}
        />
      </div>
    </Modal>
  )
}
