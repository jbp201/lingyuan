import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  LayoutPanelTop,
  Mic,
  Paperclip,
  Plus,
  Search,
  SendHorizontal,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
  Zap,
  MessagesSquare,
  BrainCircuit,
  ClipboardList,
} from 'lucide-react'
import { data, go, newChat, scope, short, show, ui, update, useData, useUI, warn } from '../core/app'
import { attachmentTypes, attachNote, attachStudio, loadAttachments } from '../core/material'
import { useBinding } from '../core/models'
import { busy, modeHelp, modeLabels, sendDraft, stopEntry } from '../core/runner'
import { allSkills, skillById, skillSearch } from '../core/skills'
import type { Skill, Thread } from '../core/types'
import type { Mode, Thinking } from '../engine'
import type { StudioSummary } from '../studio/contract'
import { isAndroid, platform } from '../platform'
import { formatBytes } from '../shared/lan'
import { icons } from './navigation'
import { Empty, IconButton, Modal, Row, Spinner } from './primitives'

export function SkillIcon({ skill, size = 20 }: { skill: Skill; size?: number }) {
  const Icon = icons[skill.icon] ?? Sparkles
  return (
    <span className={'tone skill-icon ' + skill.accent}>
      <Icon size={size} strokeWidth={1.75} />
    </span>
  )
}
export function invokeSkill(skill: Skill, prompt?: string) {
  newChat(prompt || '', {
    skillId: skill.id,
    mode: ['full-stack', 'debug', 'architecture'].includes(skill.id)
      ? 'plan'
      : ['game-modeler', 'slides', 'office-clerk', 'spreadsheet'].includes(skill.id)
        ? 'execute'
        : data().defaultMode,
  })
}

function AttachPicker({ close }: { close: () => void }) {
  const [query, setQuery] = useState('')
  const notes = useData((s) => s.notes)
  const [items, setItems] = useState<StudioSummary[]>([])
  const [pending, setPending] = useState<string>()
  useEffect(() => {
    let valid = true
    import('../studio/library')
      .then((m) => m.listStudioItems(scope()))
      .then((r) => {
        if (valid) setItems(r)
      })
      .catch(warn)
    return () => {
      valid = false
    }
  }, [])
  const pick = async (it: StudioSummary) => {
    setPending(it.id)
    try {
      await attachStudio(it.id, it.title)
      close()
    } catch (e) {
      warn(e)
    } finally {
      setPending(undefined)
    }
  }
  return (
    <Modal title="引用本机资料" hint="所选材料的文字将随下一条消息发送。" close={close}>
      <div className="search-box">
        <Search size={16} />
        <input
          type="search"
          placeholder="查找作品或笔记"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="group-list">
        {notes
          .filter((n) => (n.title + n.content).includes(query))
          .map((n) => (
            <Row
              key={n.id}
              icon={FileText}
              title={n.title}
              note={short(n.content, 48)}
              onClick={() => {
                attachNote(n)
                close()
              }}
            />
          ))}
        {items
          .filter((n) => (n.title + n.preview).includes(query))
          .map((it) => (
            <Row
              key={it.id}
              title={it.title}
              icon={LayoutPanelTop}
              note={short(it.preview, 48)}
              onClick={() => void pick(it)}
            >
              {pending === it.id && <Spinner />}
            </Row>
          ))}
      </div>
      {!items.length && !notes.length && (
        <Empty
          title="还没有资料"
          icon={FolderOpen}
          action={
            <button
              className="btn"
              onClick={() => {
                close()
                go('studio')
              }}
            >
              打开科研办公
            </button>
          }
        />
      )}
    </Modal>
  )
}
export function Composer({ thread }: { thread?: Thread }) {
  const { draft, mode, attachments, skillId, project } = useUI()
  const projects = useData((s) => s.projects),
    thinking = useData((s) => s.thinking)
  const binding = useBinding()
  const [menu, setMenu] = useState<'add' | 'mode' | 'skills' | 'files' | 'options' | 'projects'>()
  const [loading, setLoading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const role = skillById(skillId),
    working = busy(thread),
    isRemote = !!thread?.origin
  const space = projects.find((p) => p.id === project)
  const query = draft.match(/^\/([^\s]*)$/)?.[1]
  const matches = skillSearch(allSkills(), query || '')
  const [highlight, move] = useState(0)
  const visible = menu === 'skills' || (query !== undefined && matches.length > 0)
  const close = () => setMenu(undefined)
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !document.querySelector('dialog[open]'))
        setMenu(undefined)
    }
    const escape = (e: Event) => {
      if (menu) {
        setMenu(undefined)
        e.preventDefault()
      }
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('lingyuan:back', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('lingyuan:back', escape)
    }
  }, [menu])
  useLayoutEffect(() => {
    if (area.current) {
      area.current.style.height = '1px'
      area.current.style.height = Math.min(area.current.scrollHeight, 164) + 'px'
    }
    move(0)
  }, [draft])
  const send = () => {
    if (!draft.trim() && !attachments.length) {
      area.current?.focus()
      return
    }
    close()
    void sendDraft()
  }
  const select = (skill: Skill) => {
    show({ draft: query !== undefined ? '' : draft, skillId: skill.id })
    close()
    requestAnimationFrame(() => area.current?.focus())
  }
  const edit = (value: string) => {
    const command = value.match(/^\/(\S+)\s+([\s\S]*)/)
    if (command) {
      const found = allSkills().find(
        (s) => s.id.toLowerCase() === command[1].toLowerCase() || s.name === command[1],
      )
      if (found) {
        show({ draft: command[2], skillId: found.id })
        close()
        return
      }
    }
    show({ draft: value })
  }
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    const items = [...files]
    close()
    setLoading(true)
    try {
      await loadAttachments(items)
    } catch (e) {
      warn(e)
    } finally {
      setLoading(false)
    }
  }
  const chooseFiles = () => {
    close()
    file.current?.click()
  }
  const setProject = (value?: string) => {
    show({ project: value })
    if (thread)
      update((s) => ({
        threads: s.threads.map((t) => (t.id === thread.id ? { ...t, project: value } : t)),
      }))
    close()
  }
  const quick = (type: Mode) => {
    show({ mode: type })
    close()
    area.current?.focus()
  }
  const ModeIcon = mode === 'execute' ? Zap : mode === 'plan' ? ClipboardList : MessagesSquare
  return (
    <div
      className={'compose-shell ' + (thread ? 'compact-compose' : '') + (dragging ? ' dragging' : '')}
      ref={box}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        void upload(e.dataTransfer.files)
      }}
    >
      <input
        hidden
        ref={file}
        multiple
        type="file"
        accept={attachmentTypes}
        onChange={(e) => {
          void upload(e.target.files)
          e.target.value = ''
        }}
      />
      {visible && (
        <div className="composer-menu skill-suggestions">
          <div className="menu-label">
            选择技能
            <button className="text-btn" onClick={() => go('skills')}>
              全部技能
              <ChevronRight size={14} />
            </button>
          </div>
          {matches.slice(0, 7).map((s, i) => (
            <button key={s.id} data-active={i === highlight} onClick={() => select(s)}>
              <SkillIcon skill={s} size={16} />
              <span className="row-data">
                <strong>{s.name}</strong>
                <small>{s.description}</small>
              </span>
              <kbd>/{s.id}</kbd>
            </button>
          ))}
        </div>
      )}
      {menu === 'mode' && (
        <div className="composer-menu mode-menu">
          {(['chat', 'plan', 'execute'] as Mode[]).map((m) => (
            <button key={m} data-active={m === mode} onClick={() => quick(m)}>
              <span className="row-data">
                <strong>{modeLabels[m]}</strong>
                <small>{modeHelp[m]}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {menu === 'add' && (
        <div className="composer-menu">
          <button onClick={chooseFiles}>
            <Paperclip size={17} />
            上传文件或图片
          </button>
          <button onClick={() => setMenu('files')}>
            <FileText size={17} />
            引用本机资料
          </button>
          <button onClick={() => go('knowledge')}>
            <Search size={17} />
            从知识库找证据
          </button>
          <button onClick={() => setMenu('skills')}>
            <Sparkles size={17} />
            选择技能
          </button>
          <button onClick={() => setMenu('projects')}>
            <Folder size={17} />
            关联项目
          </button>
          <button onClick={() => setMenu('options')}>
            <SlidersHorizontal size={17} />
            思考强度
          </button>
        </div>
      )}
      {menu === 'files' && <AttachPicker close={close} />}
      {menu === 'options' && (
        <Modal
          small
          title="思考强度"
          hint="强度越高，可能需要更多时间和模型额度。实际可用档位取决于模型。"
          close={close}
        >
          <div className="group-list">
            {(
              [
                ['auto', '跟随模型'],
                ['off', '关闭思考'],
                ['low', '轻量'],
                ['medium', '中等'],
                ['high', '深入'],
                ['max', '最高'],
              ] as [Thinking, string][]
            ).map(([k, v]) => (
              <Row
                title={v}
                icon={BrainCircuit}
                key={k}
                onClick={() => {
                  update({ thinking: k })
                  close()
                }}
              >
                {thinking === k && <span className="tag">当前</span>}
              </Row>
            ))}
          </div>
        </Modal>
      )}
      {menu === 'projects' && (
        <div className="composer-menu">
          <button onClick={() => setProject(undefined)}>不关联项目</button>
          {projects.map((p) => (
            <button key={p.id} onClick={() => setProject(p.id)}>
              <Folder size={16} />
              {p.title}
            </button>
          ))}
          <button className="accent" onClick={() => go('spaces')}>
            <Plus size={16} />
            新建或管理项目
          </button>
        </div>
      )}
      {(role || space || loading || attachments.length > 0) && (
        <div className="compose-chips">
          {space && (
            <button className="chip" onClick={() => setProject(undefined)}>
              <Folder size={14} />
              {space.title}
              <X size={13} />
            </button>
          )}
          {role && (
            <button className="chip selected" onClick={() => show({ skillId: undefined })}>
              <Sparkles size={14} />
              {role.name}
              <X size={13} />
            </button>
          )}
          {attachments.map((f) => (
            <button
              className="chip"
              key={f.id}
              title={f.name + ' ' + formatBytes(f.size)}
              onClick={() => show({ attachments: attachments.filter((a) => a.id !== f.id) })}
            >
              {f.image ? <img src={f.image} alt="" /> : <FileText size={14} />}
              <span>{short(f.name, 23)}</span>
              <X size={13} />
            </button>
          ))}
          {loading && (
            <span className="chip">
              <Spinner />
              读取材料…
            </span>
          )}
        </div>
      )}
      <textarea
        data-composer
        rows={1}
        ref={area}
        value={draft}
        placeholder={
          dragging
            ? '松开以添加文件'
            : isRemote
              ? '回复 ' + thread?.origin?.name + ' 上的任务…'
              : working
                ? '补充要求，将在当前任务结束后继续…'
                : role
                  ? '交给' + role.name + '处理…'
                  : thread
                    ? '继续提问…'
                    : '说说你想做什么，输入 / 调用技能'
        }
        aria-label="输入任务"
        onChange={(e) => edit(e.target.value)}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault()
            void upload(e.clipboardData.files)
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (visible && matches.length > 0) {
            const n = Math.min(matches.length, 7)
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              move((v) => (v + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
              return
            }
            if ((e.key === 'Enter' || e.key === 'Tab') && matches[highlight]) {
              e.preventDefault()
              select(matches[highlight])
              return
            }
          }
          if (e.key === 'Escape') {
            if (query !== undefined) show({ draft: '' })
            close()
            return
          }
          if (e.key === 'Enter' && !e.shiftKey && (!isAndroid || e.ctrlKey)) {
            e.preventDefault()
            send()
          }
        }}
      />
      <div className="compose-actions">
        {!isRemote ? (
          <>
            <IconButton
              icon={Plus}
              size={21}
              label="添加文件、技能或项目"
              extra="add-button"
              active={menu === 'add'}
              onClick={() => setMenu(menu === 'add' ? undefined : 'add')}
            />
            <button
              className="tool-btn"
              data-mode={mode}
              onClick={() => setMenu(menu === 'mode' ? undefined : 'mode')}
            >
              <ModeIcon size={16} />
              {modeLabels[mode]}
              <ChevronDown size={13} />
            </button>
            <button
              className="tool-btn wide-tool"
              title="选择技能"
              onClick={() => setMenu(menu === 'skills' ? undefined : 'skills')}
            >
              <Sparkles size={15} />
              技能
            </button>
            <div className="flex-1" />
            {platform.dictate && (
              <IconButton
                icon={Mic}
                label="语音输入"
                size={16}
                disabled={loading}
                onClick={async () => {
                  const key = scope()
                  try {
                    const text = await platform.dictate!()
                    if (text && key === scope()) edit(ui().draft + text)
                  } catch (e) {
                    warn(e)
                  }
                }}
              />
            )}
            <button
              className="tool-btn model-switch"
              onClick={() => show({ activeDialog: 'route' })}
              title="切换模型"
            >
              <span>{binding?.route.model || '连接模型'}</span>
              <ChevronDown size={14} />
            </button>
          </>
        ) : (
          <span className="remote-compose">
            <SendHorizontal size={14} />由 {thread?.origin?.name} 执行
          </span>
        )}
        {working && (
          <IconButton
            label="停止任务"
            icon={Square}
            onClick={() => stopEntry(thread!, working.id)}
            extra="stop-button"
            size={15}
          />
        )}
        {(!working || draft.trim() || attachments.length > 0) && (
          <button
            className="send"
            title="发送"
            aria-label="发送任务"
            disabled={loading || (!draft.trim() && !attachments.length)}
            onClick={send}
          >
            <ArrowUp size={21} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </div>
  )
}
