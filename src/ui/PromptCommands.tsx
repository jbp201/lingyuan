import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArchiveRestore,
  BookOpen,
  Bookmark,
  Layers3,
  Boxes,
  Check,
  ChevronLeft,
  CloudDownload,
  CircleHelp,
  ListFilter,
  Cpu,
  KeyRound,
  Plug,
  FolderOpen,
  FolderTree,
  Gauge,
  GitBranch,
  GitPullRequest,
  Globe2,
  History,
  LockKeyhole,
  MessagesSquare,
  UsersRound,
  Target,
  NotebookPen,
  Paperclip,
  Search,
  Settings2,
  ShieldCheck,
  SquarePen,
  X,
  type LucideIcon,
} from 'lucide-react'
import { data, safeError, toast } from '../core/app'
import { isModelTarget, modelTarget, pinModelSet } from '../core/quick-binding'
import { install, localCatalog, useMarket } from '../catalog/market'
import { fileAccessName, fileAccessOptions } from '../core/file-access'
import { allSkills, commandSkill, skillCommand, skillSearch } from '../core/skills'
import { smart } from '../method-match/choice'
import type { FileAccess, Skill, Thread, ModelSet } from '../core/types'
import { useStopKeys } from './useStopKeys'
import './prompt-commands.css'
import { freshDraft, restoreQuestion } from '../conversation-context/fresh'

type Item = {
  code: string
  title: string
  icon: LucideIcon
  hint?: string
  pick: () => void
  skill?: boolean
  extension?: boolean
  preset?: boolean
  selected?: boolean
}
type Name =
  | 'model'
  | 'api'
  | 'mcp'
  | 'preset'
  | 'effort'
  | 'context'
  | 'fresh'
  | 'compact'
  | 'skills'
  | 'mode'
  | 'git'
  | 'worktree'
  | 'files'
  | 'folder'
  | 'side'
  | 'team'
  | 'goal'
  | 'write'
  | 'attach'
  | 'web'
  | 'search'
  | 'history'
  | 'projects'
  | 'help'
type Actions = Partial<Record<Name, () => void>>
const labels: [Name, string, LucideIcon, string?][] = [
  ['model', '切换模型', Cpu, '模型 分组 令牌 model'],
  ['api', '添加 API', KeyRound, '第三方 接口 密钥 自定义 模型 DeepSeek API Base URL'],
  ['mcp', '工具服务', Plug, 'MCP 外部 工具 服务 接口 工具服务'],
  ['effort', '思考强度', Gauge, '思考 推理 think reasoning'],
  ['side', '打开侧聊', MessagesSquare, '侧聊 sidechat'],
  ['goal', '交付目标', Target, '目标 成果 验收 文件 交付 请求上限 goal'],
  ['team', '团队分工', UsersRound, '团队 分工 并行 成员 多模型 review'],
  ['skills', '选择技能', Boxes, '技能 skill market'],
  ['git', 'Git 仓库', GitBranch, '版本管理 repository changes'],
  ['files', '项目文件', FolderTree, '目录 文件 引用'],
  ['folder', '选择项目文件夹', FolderOpen, '目录 文件夹 workspace'],
  ['worktree', '任务工作树', GitPullRequest, '分支 独立目录 worktrees'],
  ['context', '查看对话上下文', Layers3, '上下文 预算 用量 历史 context'],
  ['fresh', '本轮不带上文', Layers3, '本次 独立 提问 跳过 历史 不带上文 fresh'],
  ['compact', '本机整理上下文', ArchiveRestore, '压缩 摘录 compact 整理'],
  ['write', '并排写作', NotebookPen, '文档 文稿 paper'],
  ['preset', '常用组合', Bookmark, '配置 preset presets 常用 组合'],
  ['mode', '切换模式', Settings2, '规划 执行 仅对话'],
  ['attach', '添加附件', Paperclip, '上传 文件 upload'],
  ['web', '联网查证', Globe2, '联网 搜寻 online'],
  ['search', '搜对话', Search, '搜索 查找'],
  ['history', '项目对话历史', History, '历史 记录'],
  ['projects', '关联项目', BookOpen, '空间 项目'],
  ['help', '使用手册', CircleHelp, '帮助 manual'],
]
type Props = {
  field: RefObject<HTMLTextAreaElement | null>
  disabled?: boolean
  thread?: Thread
  folder?: string
  draft: string
  edit: (value: string) => void
  access?: { value: FileAccess; pick: (value: FileAccess) => void }
  actions: Actions
  skill?: (skill: Skill) => void
  preset?: { code: boolean; adopt: (row: ModelSet) => void }
}

const normalize = (value: string) => value.trim().normalize('NFKC').toLowerCase()
function commands(
  { actions, skill, access, preset, thread }: Props,
  query: string,
  local?: Skill[],
): Item[] {
  const q = normalize(query)
  const items: Item[] = []
  for (const [code, title, icon, keywords] of labels) {
    const pick = code === 'fresh' ? () => {} : actions[code]
    if (!pick && code === q && !commandSkill(q)) {
      const message =
        code === 'context' || code === 'compact' || code === 'side' || code === 'write'
          ? '请先打开一条本机对话'
          : code === 'git' || code === 'worktree'
            ? '请在电脑上打开本机项目文件夹'
            : code === 'files'
              ? '请先关联项目文件夹并开始对话'
              : '当前输入框暂不支持此操作'
      return [{ code, title: message, icon, pick: () => toast(message) }]
    }
    if (
      pick &&
      (code.startsWith(q) ||
        title.toLowerCase().includes(q) ||
        keywords?.split(' ').some((k) => k.startsWith(q)))
    )
      items.push({ code, title, icon, pick })
  }
  if (
    access &&
    ('permission'.startsWith(q) || 'permissions' === q || '文件权限'.includes(q) || q === 'access')
  ) {
    items.splice(1, 0, {
      code: 'permission',
      title: '文件权限',
      hint: fileAccessName(access.value),
      icon: ShieldCheck,
      pick: () => {},
    })
  }
  if (!access && actions.folder && ['permission', 'permissions', '文件权限', '权限', 'access'].includes(q))
    items.unshift({ code: 'folder', title: '先选择项目文件夹', icon: FolderOpen, pick: actions.folder })
  const sets = data().modelSets
  if (preset && q && sets?.length) {
    const target = modelTarget(thread, preset.code)
    const matches = sets
      .filter((row) => normalize(row.name).includes(q))
      .sort((a, b) => Number(normalize(b.name) === q) - Number(normalize(a.name) === q))
      .slice(0, 6)
      .map((row) => ({
        code: 'preset-' + row.id,
        title: row.name,
        icon: Bookmark,
        preset: true,
        pick: () => {
          pinModelSet(target, row)
          preset.adopt(row)
          toast('已切换到「' + row.name + '」')
        },
      }))
    if (matches.length && normalize(matches[0].title) === q && !items.some((row) => row.code === q))
      items.unshift(...matches)
    else items.push(...matches)
  }
  if (skill) {
    const favorites = new Set(data().favorites)
    const found = q
      ? skillSearch([smart, ...allSkills()], query)
      : allSkills().filter((item) => favorites.has(item.id))
    const exact = q ? commandSkill(q) : undefined

    const visible = found.slice(0, q ? 9 : 3).map((s) => ({
      code: skillCommand(s),
      title: s.name,
      icon: Boxes,
      skill: true,
      hint: s.group,
      pick: () => skill(s),
    }))
    if (exact && visible.length && !items.some((row) => row.code === q)) return [...visible, ...items]
    if (!q && items.length > 5) items.splice(5, 0, ...visible)
    else items.push(...visible)
    if (q.length >= 2 && local?.length && !exact) {
      const installed = new Set(allSkills().map((item) => item.id))
      const listed = skillSearch(
        local.filter((item) => !installed.has(item.id)),
        query,
      )
      const target = modelTarget(thread, !!preset?.code)
      const choices = listed.slice(0, 4).map((row) => ({
        code: row.id,
        title: row.name,
        icon: CloudDownload,
        skill: true,
        extension: true,
        hint: '安装并使用 · ' + row.group,
        pick: () => {
          if (!isModelTarget(target)) throw Error('对话已变化，请重新选择。')
          skill(install(row))
        },
      }))
      if (
        choices.length &&
        (choices[0].code === q || normalize(choices[0].title) === q) &&
        !items.some((row) => row.code === q || normalize(row.title) === q)
      )
        items.unshift(...choices)
      else items.push(...choices)
    }
  }
  return items
}

type Recall = { scope: string; values: string[]; index: number }
function sentText(thread?: Thread) {
  const result: string[] = []
  if (!thread || thread.origin) return result
  for (let i = thread.entries.length - 1; i >= 0 && result.length < 40; i--) {
    const entry = thread.entries[i]
    if (
      entry.role !== 'user' ||
      entry.plan ||
      entry.planStep ||
      entry.origin ||
      entry.sentBy ||
      entry.windowTask ||
      entry.state === 'queued' ||
      entry.state === 'stopped' ||
      !entry.text.trim()
    )
      continue
    const value = restoreQuestion(entry)
    if (value !== result.at(-1)) result.push(value)
  }
  return result
}

/** The draft and file chips stay in their original store. Ctrl+/ searches
 * independently. Only an explicit local choice can change a permission. */
export function usePromptCommands(props: Props) {
  const { field, thread, draft, edit, access } = props
  const [search, filter] = useState<string>()
  const [hidden, hide] = useState<string>()
  const [submenu, showAccess] = useState(false)
  const [index, move] = useState(0)
  const history = useRef<Recall | undefined>(undefined)
  const box = useRef<HTMLDivElement>(null)
  const find = useRef<HTMLInputElement>(null)
  const identifier = useId()
  const identity = JSON.stringify([thread?.id, props.folder])
  const independent = search !== undefined
  const typed =
    hidden === draft || /^\/fresh\s/iu.test(draft)
      ? undefined
      : draft.replace(/[ \t]+$/u, '').match(/^\/([^\s/\\]*)$/u)?.[1]
  const query = search?.replace(/^\//, '') ?? typed
  const options = !!access && submenu
  const active = !props.disabled && !thread?.origin && (options || query !== undefined)
  const showSkills = active && !options && !!props.skill
  const local = useMarket((s) => (showSkills ? s.catalog?.skills : undefined))
  useEffect(() => {
    if (showSkills && !local) void localCatalog()
  }, [showSkills, local])
  const rows: Item[] = !active
    ? []
    : options
      ? fileAccessOptions.map((level) => ({
          code: level.id,
          title: level.name,
          icon: level.id === 'read' ? LockKeyhole : level.id === 'ask' ? ShieldCheck : SquarePen,
          selected: access?.value === level.id,
          hint: level.tip,
          pick: () => access?.pick(level.id),
        }))
      : commands(props, query || '', local)
  const open = active && (rows.length > 0 || independent)
  const stopHint = useStopKeys(thread, field, !!props.disabled || open)
  const marked = index < rows.length ? index : 0
  const reset = () => {
    filter(undefined)
    showAccess(false)
    move(0)
    history.current = undefined
  }
  const focus = () => requestAnimationFrame(() => field.current?.focus({ preventScroll: true }))
  const dismiss = () => {
    reset()
    hide(draft)
  }
  useEffect(() => {
    reset()
    hide(undefined)
  }, [identity])
  useEffect(() => {
    if (hidden !== draft) hide(undefined)
    if (history.current && history.current.values[history.current.index] !== draft)
      history.current = undefined
    if (!independent) showAccess(false)
  }, [draft])
  useEffect(() => {
    if (props.disabled) reset()
  }, [props.disabled])
  useLayoutEffect(() => {
    if (!open) return
    const menu = box.current,
      area = field.current
    if (!menu || !area) return
    const position = () => {
      const input = area.getBoundingClientRect()
      const bounds = area.closest('.compose-shell,.ly-pa-compose')?.getBoundingClientRect()
      const viewport = window.visualViewport
      const h = viewport?.height ?? window.innerHeight
      const y = viewport?.offsetTop ?? 0
      const w = window.innerWidth
      const usable = bounds && Math.max(bounds.top - y, h + y - bounds.bottom) > 185
      const anchor = usable ? bounds : input
      const width = Math.min(448, w - 20, Math.max(300, input.width + 18))
      const left = Math.max(10, Math.min(w - width - 10, usable ? bounds.left : input.left - 9))
      const above = anchor.top - y - 12,
        below = h + y - anchor.bottom - 12
      // A landscape IME can leave less room above the field than one full
      // menu row and its header. Keep typed completions off the input and Send.
      const strip =
        !independent &&
        !options &&
        document.documentElement.hasAttribute('data-ly-android') &&
        !!bounds &&
        Math.max(bounds.top - y, h + y - bounds.bottom) < 116
      const changed = menu.hasAttribute('data-strip') !== strip
      menu.toggleAttribute('data-strip', strip)
      const edge = strip && bounds.top - y >= 38 ? bounds.top : anchor.top
      const up = strip || above >= below
      const height = strip
        ? Math.max(0, Math.min(52, Math.floor(edge - y) - 4))
        : Math.min(h - 8, 324, Math.max(104, up ? above : below))
      Object.assign(menu.style, {
        width: width + 'px',
        left: left + 'px',
        maxHeight: height + 'px',
        top: up ? 'auto' : Math.min(h + y - height, anchor.bottom + 4) + 'px',
        bottom: up ? Math.max(0, window.innerHeight - edge + (strip ? 2 : 4)) + 'px' : 'auto',
      })
      if (changed)
        menu
          .querySelector<HTMLElement>('[data-active="true"]')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    }
    position()
    const watch = new ResizeObserver(position)
    watch.observe(area)
    const shell = area.closest('.compose-shell,.ly-pa-compose')
    if (shell) watch.observe(shell)
    window.addEventListener('resize', position)
    window.visualViewport?.addEventListener('resize', position)
    if (independent && !options) find.current?.focus({ preventScroll: true })
    return () => {
      watch.disconnect()
      window.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('resize', position)
    }
  }, [open, independent, options, field])
  useLayoutEffect(() => {
    if (open) document.getElementById(identifier + '-' + marked)?.scrollIntoView({ block: 'nearest' })
  }, [identifier, open, marked, query, options])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (
        !box.current?.contains(e.target as Node) &&
        e.target !== field.current &&
        !(e.target as Element)?.closest?.('button.send,.ly-pa-send')
      )
        dismiss()
    }
    const back = (e: Event) => {
      dismiss()
      e.preventDefault()
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('lingyuan:back', back)
    window.addEventListener('lingyuan:scope-leave', dismiss)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('lingyuan:back', back)
      window.removeEventListener('lingyuan:scope-leave', dismiss)
    }
  }, [open, draft, field])

  const choose = (row: Item) => {
    if (!open || props.disabled || !field.current?.isConnected || field.current.value !== draft) return
    if (row.code === 'fresh' && !row.skill && !row.preset && !row.extension) {
      const next = freshDraft(independent ? draft : '')
      if (next.length > 60000) return toast('请先缩短草稿后再设为独立提问。', 'alert')
      reset()
      hide(next)
      edit(next)
      focus()
      return
    }
    if (row.code === 'permission' && !row.skill && access) {
      showAccess(true)
      move(fileAccessOptions.findIndex((o) => o.id === access.value))
      focus()
      return
    }
    if (row.preset || row.extension) {
      try {
        row.pick()
      } catch (e) {
        toast(safeError(e), 'alert')
        return
      }
    }
    if (!independent) edit('')
    else hide(draft)
    reset()
    if (!row.preset && !row.extension) row.pick()
    if (options || row.skill || row.preset) focus()
  }
  const submit = () => {
    if (!open) return false
    const menu = box.current
    if (menu?.hasAttribute('data-strip')) {
      // Swiping only browses commands. Don't activate a highlighted item
      // that has moved out of sight, even if the submit button was tapped.
      const item = menu.querySelector<HTMLElement>('[data-active="true"]')
      const list = item?.parentElement?.getBoundingClientRect()
      if (!item || !list) return true
      const r = item.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (r.left < list.left - 1 || r.right > list.right + 1 || !item.contains(hit)) {
        item.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        focus()
        return true
      }
    }
    if (rows[marked]) choose(rows[marked])
    return true
  }
  const recall = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget
    if (
      e.ctrlKey ||
      e.altKey ||
      e.shiftKey ||
      e.metaKey ||
      (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') ||
      el.selectionStart !== draft.length ||
      el.selectionEnd !== draft.length
    )
      return false
    let current = history.current
    if (!draft && e.key === 'ArrowUp') {
      const values = sentText(thread)
      if (!values.length) return false
      current = history.current = { scope: identity, values, index: -1 }
    }
    if (!current || current.scope !== identity || draft !== (current.values[current.index] ?? ''))
      return false
    e.preventDefault()
    current.index = Math.max(
      -1,
      Math.min(current.values.length - 1, current.index + (e.key === 'ArrowUp' ? 1 : -1)),
    )
    const text = current.values[current.index] ?? ''
    if (current.index < 0) history.current = undefined
    hide(text)
    edit(text)
    requestAnimationFrame(() => {
      if (el.value === text) el.setSelectionRange(text.length, text.length)
    })
    return true
  }
  const handle = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || props.disabled || thread?.origin)
      return false
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === '/' || e.code === 'Slash')) {
      e.preventDefault()
      e.stopPropagation()
      if (independent) {
        dismiss()
        focus()
      } else {
        reset()
        filter('')
      }
      return true
    }
    if (!open) return e.currentTarget === field.current && recall(e as KeyboardEvent<HTMLTextAreaElement>)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (options) {
        showAccess(false)
        move(0)
      } else {
        dismiss()
        focus()
      }
      return true
    }
    if (e.shiftKey || e.altKey || ((e.ctrlKey || e.metaKey) && e.key !== 'Enter')) return false
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
      e.preventDefault()
      move((marked + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length)
      return true
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && rows[marked]) {
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat && box.current?.hasAttribute('data-strip')) return true
      return submit()
    }
    return false
  }
  const attrs = open
    ? {
        'aria-autocomplete': 'list' as const,
        'aria-controls': identifier,
        'aria-activedescendant': rows[marked] ? identifier + '-' + marked : undefined,
      }
    : {}
  const layer =
    open &&
    createPortal(
      <div className="ly-prompt-menu" role="group" aria-label="快捷操作" ref={box}>
        <div className="ly-prompt-top">
          {options ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                showAccess(false)
                move(0)
              }}
            >
              <ChevronLeft size={15} />
              文件权限
            </button>
          ) : independent ? (
            <>
              <Search size={15} />
              <input
                ref={find}
                aria-label="查找快捷操作"
                {...attrs}
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="搜索操作或技能"
                value={search}
                onChange={(e) => {
                  filter(e.target.value)
                  move(0)
                }}
                onKeyDown={handle}
              />
            </>
          ) : (
            <>
              <ListFilter size={14} />
              <span>{props.skill ? '操作和技能' : '操作'}</span>
              <kbd>Ctrl /</kbd>
            </>
          )}
          <button
            className="ly-prompt-close"
            type="button"
            aria-label="关闭快捷操作"
            onClick={() => {
              dismiss()
              focus()
            }}
          >
            <X size={14} />
          </button>
        </div>
        <div
          className="ly-prompt-list"
          data-permissions={options}
          role="listbox"
          aria-label={options ? '当前项目文件权限' : '快捷操作和技能'}
          id={identifier}
        >
          {rows.map(({ code, icon: Icon, selected, skill, preset, extension, title, hint }, i) => (
            <button
              key={code + '-' + i}
              type="button"
              role="option"
              id={identifier + '-' + i}
              aria-selected={options ? selected : marked === i}
              data-active={marked === i}
              title={hint || title}
              onMouseDown={(e) => e.preventDefault()}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && marked !== i) move(i)
              }}
              onClick={() => choose(rows[i])}
            >
              <Icon size={16} />
              <span>
                <b>{title}</b>
                {hint && <small>{hint}</small>}
              </span>
              {options ? (
                selected && <Check size={16} />
              ) : preset ? (
                <kbd>
                  <em>组合</em>
                </kbd>
              ) : (
                <kbd>
                  {skill && <em>{extension ? '精选' : '技能'}</em>}/{code}
                </kbd>
              )}
            </button>
          ))}
          {!rows.length && <p className="footnote">未找到匹配的操作</p>}
        </div>
      </div>,
      document.body,
    )
  return {
    layer: stopHint
      ? createPortal(
          <span className="ly-stop-hint" role="status">
            再按一次 Esc 停止当前任务
          </span>,
          document.body,
        )
      : layer,
    submit,
    handle,
    opened: open,
    attrs: !independent || options ? attrs : {},
    changed: () => {
      move(0)
      history.current = undefined
      hide(undefined)
      showAccess(false)
    },
  }
}
