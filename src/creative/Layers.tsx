import { useEffect, useRef, useState } from 'react'
import {
  Box,
  Boxes,
  ChevronDown,
  ChevronRight,
  Circle,
  Cone,
  Cylinder,
  Diamond,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  FilePlus2,
  Lock,
  LockOpen,
  Orbit,
  PanelsTopLeft,
  Search,
  Spline,
  Amphora,
  Triangle,
} from 'lucide-react'
import { IconButton } from '../ui/primitives'
import { shapes, type Kind, type Part } from './scene'
import type { SceneEditor } from './editor'
import { gamePresets } from './game-presets'
import { covers } from './covers'
import type { SceneData } from './scene'

const icons: Record<Kind, typeof Box> = {
  box: Box,
  rounded: Box,
  sphere: Circle,
  gem: Diamond,
  cylinder: Cylinder,
  cone: Cone,
  dome: Circle,
  torus: Orbit,
  capsule: Cylinder,
  wedge: Triangle,
  arch: PanelsTopLeft,
  group: Folder,
  mesh: Boxes,
  lathe: Amphora,
  pipe: Spline,
}
export type AddShape = (kind: Exclude<Kind, 'mesh'>) => void

function Illustration({ kind }: { kind: Exclude<Kind, 'group' | 'mesh'> }) {
  const paths = {
    lathe: (
      <>
        <ellipse cx="16" cy="5" rx="6" ry="2" />
        <path d="M10 5v5C10 14 4 14 4 20S9 29 16 29 28 26 28 20 22 14 22 10V5M10 10Q16 13 22 10M5 17Q16 24 27 17" />
      </>
    ),
    pipe: (
      <>
        <path d="M3 26V13C3-1 29-1 29 13V26M8 26V13C8 5 24 5 24 13V26" />
        <ellipse cx="5.5" cy="26" rx="2.5" ry="1.5" />
        <ellipse cx="26.5" cy="26" rx="2.5" ry="1.5" />
      </>
    ),
    box: (
      <>
        <path d="M3 8 16 2l13 6v16l-13 6-13-6Z" />
        <path d="m3 8 13 6 13-6M16 14v16" />
      </>
    ),
    rounded: (
      <>
        <rect x="5" y="5" width="22" height="22" rx="6" />
        <path d="M9 17v-4a4 4 0 0 1 4-4h7" />
      </>
    ),
    sphere: (
      <>
        <circle cx="16" cy="16" r="13" />
        <ellipse cx="16" cy="16" rx="7" ry="13" />
        <ellipse cx="16" cy="16" rx="13" ry="5" />
      </>
    ),
    cylinder: (
      <>
        <ellipse cx="16" cy="7" rx="11" ry="4" />
        <path d="M5 7v18a11 4 0 0 0 22 0V7" />
      </>
    ),
    cone: (
      <>
        <path d="m4 24 12-21 12 21" />
        <ellipse cx="16" cy="24" rx="12" ry="4" />
      </>
    ),
    torus: (
      <g transform="rotate(-26 16 16)">
        <ellipse cx="16" cy="16" rx="14" ry="10" />
        <ellipse cx="16" cy="16" rx="7" ry="4" />
      </g>
    ),
    gem: (
      <>
        <path d="M16 2 28 9 29 21 16 30 4 22 3 10Z" />
        <path d="m3 10 8 1.5L16 2l5 11 7-4M11 11.5 4 22l17-9-5 17-5-18.5ZM21 13l8 8" />
      </>
    ),
    capsule: (
      <g transform="rotate(31 16 16)">
        <rect x="8" y="2" width="16" height="28" rx="8" />
        <path d="M8 17a8 3 0 0 0 16 0" />
      </g>
    ),
    dome: (
      <>
        <path d="M3 22C3 0 29 0 29 22" />
        <ellipse cx="16" cy="22" rx="13" ry="4" />
        <path d="M16 6c4 2 7 8 7 16" />
      </>
    ),
    arch: (
      <>
        <path d="M4 28V15a12 12 0 0 1 24 0v13h-6V15a6 6 0 0 0-12 0v13Z" />
        <path d="m10 28 3-3V13" />
      </>
    ),
    wedge: (
      <>
        <path d="M3 10 13 4l16 17-10 6-16-4Z" />
        <path d="m3 10 16 17" />
      </>
    ),
  }
  return (
    <svg
      width="27"
      height="27"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      {paths[kind]}
    </svg>
  )
}

export function PartsPalette({
  add,
  insert,
  insertProp,
}: {
  add: AddShape
  insert: () => void
  insertProp: (scene: SceneData) => void
}) {
  return (
    <div className="lyg-palette">
      <button className="lyg-insert" title="将模型或项目缩放到当前视野，作为新分组插入" onClick={insert}>
        <FilePlus2 size={16} />
        插入模型或项目
      </button>
      {(Object.keys(shapes) as (keyof typeof shapes)[]).map((kind) => (
        <button key={kind} onClick={() => add(kind)} data-add-part={kind}>
          <Illustration kind={kind} />
          <span>{shapes[kind]}</span>
        </button>
      ))}
      <button onClick={() => add('group')} data-add-part="group">
        <FolderPlus size={24} />
        <span>分组</span>
      </button>
      <strong className="lyg-prop-heading">游戏道具</strong>
      {gamePresets
        .filter((p) => p.id !== 'port')
        .map((p) => (
          <button
            type="button"
            key={p.id}
            className="lyg-prop"
            data-insert-prop={p.id}
            onClick={() => insertProp(p.build())}
            title={'插入 ' + p.name}
          >
            <img src={covers[p.id]} alt="" loading="lazy" />
            <span>{p.name}</span>
          </button>
        ))}
    </div>
  )
}

export function Layers({
  editor,
  add,
  focus,
  onPick,
}: {
  editor: SceneEditor
  add: AddShape
  focus: (id: string) => void
  onPick?: () => void
}) {
  const [filter, search] = useState('')
  const [expanded, toggle] = useState(new Set<string>())
  const { parts } = editor.scene
  const selected = editor.active
  const current = useRef<HTMLDivElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [selected?.id])
  const needle = filter.trim().toLowerCase()
  const children = new Map<string | undefined, Part[]>()
  for (const node of parts) {
    const list = children.get(node.parent) ?? []
    list.push(node)
    children.set(node.parent, list)
  }
  const trail = new Set<string>()
  let parent = selected?.parent
  while (parent) {
    trail.add(parent)
    parent = parts.find((node) => node.id === parent)?.parent
  }
  function branch(item: Part, depth: number): React.ReactNode {
    const isFolder = item.kind === 'group'
    const open = expanded.has(item.id) || trail.has(item.id)
    const nested = children.get(item.id)
    const Icon = icons[item.kind]
    const fold = () => {
      const next = new Set(expanded)
      if (open) {
        next.delete(item.id)
        if (trail.has(item.id)) editor.select(item.id)
      } else next.add(item.id)
      toggle(next)
    }
    return (
      <li key={item.id}>
        <div
          ref={selected?.id === item.id ? current : undefined}
          className="lyg-layer"
          style={{ paddingInlineStart: Math.min(5, depth) * 11 + 4 }}
          data-layer={item.id}
          data-active={selected?.id === item.id}
          data-hidden={item.hidden}
        >
          {isFolder && !needle ? (
            <button
              className="lyg-fold"
              aria-expanded={open}
              aria-label={(open ? '收起' : '展开') + item.name}
              onClick={fold}
            >
              {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
          ) : (
            <i className="lyg-fold" />
          )}
          <button
            className="lyg-pick"
            onClick={() => {
              editor.select(item.id)
              onPick?.()
            }}
            onDoubleClick={() => focus(item.id)}
            title={item.name}
          >
            <Icon size={14} />
            <span>{item.name || '未命名对象'}</span>
            {!!nested?.length && <small>{nested.length}</small>}
          </button>
          <button
            className="lyg-lock"
            title={item.locked ? '解锁' : '锁定'}
            aria-label={item.locked ? '解锁' : '锁定'}
            data-locked={item.locked}
            onClick={() => editor.patch(item.id, { locked: !item.locked }, false)}
          >
            {item.locked ? <Lock size={13} /> : <LockOpen size={13} />}
          </button>
          <button
            title={item.hidden ? '显示' : '隐藏'}
            aria-label={item.hidden ? '显示' : '隐藏'}
            onClick={() => editor.patch(item.id, { hidden: !item.hidden }, false)}
          >
            {item.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
        {nested && open && !needle && <ul>{nested.map((child) => branch(child, depth + 1))}</ul>}
      </li>
    )
  }
  const visible = needle
    ? parts.filter((item) => item.name.toLowerCase().includes(needle))
    : (children.get(undefined) ?? [])
  return (
    <>
      <div className="lyg-layers-heading">
        <div>
          <Search size={14} />
          <input
            aria-label="查找图层"
            placeholder="查找图层"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <IconButton label="添加分组" icon={FolderPlus} size={16} onClick={() => add('group')} />
      </div>
      <ul className="lyg-layers">{visible.map((node) => branch(node, 0))}</ul>
      {!visible.length && (
        <p className="lyg-tip">{needle ? '没有匹配的图层。' : '从部件库添加第一个几何体。'}</p>
      )}
    </>
  )
}
