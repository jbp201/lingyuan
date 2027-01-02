import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, Code2, FileDiff, RotateCcw, Save, Search } from 'lucide-react'
import { editorControl, singleFile } from './editor-controls'
import { bufferStamp } from './tabs'
import { copyText } from '../core/clipboard'
import type { FileAccess } from '../core/types'
import { IconButton } from '../ui/primitives'
import { Editor, type SelectionReader } from '../code/Editor'
import { ReviewChanges } from '../code/Review'
import type { ChangePlan } from '../code/contracts'
import { dirty, type BufferTab, type CodeState } from '../code/workspace'
import type { Context } from './source'
import {
  accessFor,
  canEdit,
  cursor,
  type EditBook,
  type EditTarget,
  type Task,
  type Comparison,
} from './inline'
import CompareDraft from './CompareDraft'
import '../code/code.css'
import './inline.css'

type Props = {
  ctx: Context
  tab: BufferTab
  book: EditBook
  entry: EditTarget
  access: FileAccess
  busy: boolean
  visible: boolean
  running: boolean
  run: Task
  authorized: (signal: AbortSignal) => Promise<CodeState>
  read: () => void
  desk: () => void
}
type Review = { tab: BufferTab; plan: ChangePlan; access: FileAccess }
type Conflict = 'changed' | 'missing'

export default function InlineEdit({
  ctx,
  tab,
  entry,
  book,
  busy,
  visible,
  running,
  access,
  run,
  authorized,
  read,
  desk,
}: Props) {
  const { work, project } = ctx
  const { path } = tab
  const modified = dirty(tab)
  const [target, aim] = useState(entry.target)
  const [review, examine] = useState<Review>()
  const [contrast, compare] = useState<Comparison>()
  const comparing = useRef<Comparison | undefined>(undefined)
  const [conflict, warn] = useState<Conflict>()
  const [notice, message] = useState<{ stamp: number; text: string }>()
  const status = notice?.stamp === bufferStamp(tab) ? notice.text : ''
  const mount = useRef<HTMLElement>(null)
  const returned = useRef(false)
  const inventory = work.getState().files
  const previousFiles = useRef(inventory)
  const selectionReader = useRef<SelectionReader | null>(null)
  const alive = useRef<AbortController | undefined>(undefined)
  const held = useRef<ChangePlan | undefined>(undefined)
  const checkId = useRef(0)
  const here = useRef(false)
  const locked = busy || running || !visible || !!review || !!contrast
  const point = cursor(ctx, path)
  const selection = work.codeSelection
  const lastLine = selection && selection.toLine - (selection.toColumn === 1 ? 1 : 0)
  const undoMerge = book.undoMerge(tab)
  const ask = access !== 'write'
  const save = useCallback(() => book.request(path), [book, path])
  useLayoutEffect(() => {
    comparing.current = visible ? contrast : undefined
    return () => {
      comparing.current = undefined
    }
  }, [contrast, visible])
  useLayoutEffect(() => {
    here.current = visible
    if (!visible) {
      if (held.current) void work.discard(held.current).catch(() => {})
      held.current = undefined
      examine(undefined)
      compare(undefined)
    }
    return () => {
      here.current = false
    }
  }, [visible, work])
  useLayoutEffect(() => {
    const ctrl = (alive.current = new AbortController())
    return () => {
      ctrl.abort()
      if (held.current) void work.discard(held.current).catch(() => {})
    }
  }, [work])
  useLayoutEffect(() => {
    book.mark(tab, point)
    return book.bind(path, (kind) => (kind === 'save' ? submit(false) : inspect(false)))
  })
  useLayoutEffect(() => {
    if (
      !entry.target &&
      here.current &&
      window.matchMedia('(hover: hover)').matches &&
      !document.querySelector('dialog[open]')
    )
      mount.current?.querySelector<HTMLElement>('.cm-content')?.focus({ preventScroll: true })
  }, [entry])
  function say(text: string) {
    const current = work.active
    if (current?.path === path) message({ stamp: bufferStamp(current), text })
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => message(undefined), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  // This component is local to one mounted file. Recheck the live workspace,
  // owner, linked thread and permission after every asynchronous boundary.
  function current(expected?: BufferTab, permission?: FileAccess) {
    const state = canEdit(ctx, path)
    const active = work.active
    if (
      !here.current ||
      document.hidden ||
      !active ||
      active.path !== path ||
      state.active !== path ||
      alive.current?.signal.aborted
    )
      throw Error('文件或项目已切换，请重新核对。')
    if (expected && active !== expected) throw Error('草稿已有新修改，请重新核对。')
    if (permission && permission !== accessFor(ctx)) throw Error('对话的文件权限已变化，请重新核对。')
    return active
  }
  function writeReady(expected: BufferTab, permission: FileAccess) {
    current(expected, permission)
    if (work.getState().writing || work.getState().running) throw Error('项目正在使用，请稍后再保存。')
  }
  function saved() {
    if (!here.current || work.active?.path !== path) return
    checkId.current++
    warn(undefined)
    say(dirty(work.active) ? '已写入核对的版本，后续输入仍是草稿。' : '已保存到项目')
  }
  async function checkDisk(signal: AbortSignal) {
    if (signal.aborted || !here.current || work.getState().writing) return
    const id = ++checkId.current
    const version = work.active?.base
    if (work.active?.path !== path) return
    if (!version) {
      if (work.getState().files.some((file) => file.path === path)) warn('changed')
      return
    }
    const live = () =>
      !signal.aborted &&
      here.current &&
      id === checkId.current &&
      work.active?.path === path &&
      work.active.base === version &&
      !work.getState().writing
    try {
      current()
      const disk = await work.read(path, project.lease)
      if (live()) warn(disk.version !== version.version ? 'changed' : undefined)
    } catch {
      if (live()) {
        try {
          await authorized(signal)
        } catch {
          return
        }
        if (live()) warn('missing')
      }
    }
  }
  // No polling or background reads of other tabs. The first saved view
  // was verified on entry. Existing drafts also need a disk-base check.
  useEffect(() => {
    if (!visible) {
      returned.current = true
      return
    }
    const ctrl = new AbortController()
    const check = () => {
      if (!document.hidden && !document.querySelector('dialog[open]')) void checkDisk(ctrl.signal)
    }
    if (modified || returned.current || previousFiles.current !== inventory) check()
    previousFiles.current = inventory
    returned.current = false
    window.addEventListener('focus', check)
    return () => {
      window.removeEventListener('focus', check)
      ctrl.abort()
    }
  }, [ctx, path, visible, tab.base, inventory])
  function inspect(discard: boolean) {
    if (locked) return
    void run(
      '核对已保存的版本',
      async (signal) => {
        const draft = current()
        const state = await authorized(signal)
        signal.throwIfAborted()
        writeReady(draft, access)
        const exists = !!draft.base || state.files.some((f) => f.path === path) || conflict === 'changed'
        let file = null
        if (exists) {
          try {
            file = await work.read(path, project.lease)
          } catch (e) {
            await authorized(signal)
            writeReady(draft, access)
            if (!dirty(draft)) throw e
            warn('missing')
            compare({ tab: draft, saved: draft.base, unavailable: true })
            return
          }
        }
        signal.throwIfAborted()
        writeReady(draft, access)
        const changed = file?.version !== draft.base?.version
        checkId.current++
        warn(changed ? 'changed' : undefined)
        if (changed || discard) compare({ tab: draft, saved: file })
        else say(dirty(draft) ? '已保留当前草稿，底稿没有变化。' : '已是当前版本')
      },
      path,
    )
  }
  function submit(forceReview: boolean) {
    if (locked) return
    if (conflict) {
      inspect(false)
      return
    }
    void run('核对当前文件', async (signal) => {
      const draft = current()
      if (!dirty(draft)) {
        say('没有未保存的修改')
        return
      }
      await authorized(signal)
      signal.throwIfAborted()
      writeReady(draft, access)
      let plan: ChangePlan | undefined
      try {
        plan = await work.prepareOpen()
        signal.throwIfAborted()
        writeReady(draft, access)
        const file = plan.files[0]
        if (
          plan.files.length !== 1 ||
          file.path !== path ||
          file.previous !== (draft.base?.version ?? null) ||
          file.text !== draft.text
        )
          throw Error('当前文件或草稿已变化，请重新审阅。')
        if (forceReview || ask) {
          held.current = plan
          examine({ tab: draft, plan, access })
          return
        }
        // apply(editor=true) checks the draft again. Changes typed during
        // the actual write remain dirty against the newly persisted version.
        await work.apply(plan, undefined, true)
        plan = undefined
        saved()
      } catch (e) {
        if (!signal.aborted && here.current) {
          if (draft.base) {
            await checkDisk(signal)
          } else if (work.active === draft) {
            const file = await work.read(path, project.lease).catch(() => null)
            if (file && !signal.aborted && work.active === draft) warn('changed')
          }
        }
        throw e
      } finally {
        if (plan && held.current !== plan) void work.discard(plan).catch(() => {})
      }
    })
  }
  function dismiss() {
    held.current = undefined
    examine(undefined)
    const signal = alive.current?.signal
    if (signal && work.active === review?.tab) void checkDisk(signal)
  }
  async function verified(data: Comparison) {
    const signal = alive.current?.signal
    if (!signal) throw Error('此文件已关闭。')
    await authorized(signal)
    signal.throwIfAborted()
    confirmCurrent(data)
  }
  function confirmCurrent(data: Comparison) {
    if (comparing.current !== data) throw Error('比较已结束，请重新核对。')
    writeReady(data.tab, access)
  }
  async function recheck(data: Comparison) {
    await verified(data)
    const file = await work.read(path, project.lease)
    confirmCurrent(data)
    checkId.current++
    if (file.version === data.tab.base?.version) {
      warn(undefined)
      compare(undefined)
      say('文件已恢复到原版本，草稿仍保留。')
    } else {
      warn('changed')
      compare({ tab: data.tab, saved: file })
    }
  }
  async function reconcile(data: Comparison, text: string, line: number) {
    if (!data.saved || data.unavailable) throw Error('请重新核对当前文件。')
    await verified(data)
    const change = await work.reconcileDraft(project.lease, data.tab, data.saved, text, () =>
      confirmCurrent(data),
    )
    book.merged(change)
    checkId.current++
    warn(undefined)
    aim({ path, line, column: 1 })
  }
  function revertMerge() {
    if (!undoMerge || locked) return
    void run(
      '核对草稿',
      async (signal) => {
        await authorized(signal)
        signal.throwIfAborted()
        writeReady(tab, access)
        if (book.undoMerge(tab) !== undoMerge) throw Error('草稿已经变化，请重新比较。')
        undoMerge()
        book.reset(path)
        checkId.current++
        warn('changed')
        aim({ path, line: 1, column: 1 })
      },
      path,
    )
  }
  async function restore(data: Comparison) {
    await verified(data)
    const original = data.saved
    if (!original) {
      if (data.tab.base) throw Error('无法确认已保存的版本，请重新核对。')
      book.forget(path)
      work.closeFile(path, true)
      return
    }
    await work.openFile(path, 0, 1, true, 0, undefined, (file) => {
      confirmCurrent(data)
      if (file.path !== path || file.version !== original.version || file.text !== original.text)
        throw Error('已保存的文件又有变化。草稿未删除，请重新比较。')
      return true
    })
    const latest = current()
    if (latest.base?.version !== original.version || dirty(latest)) throw Error('文件已变化，请重新核对。')
    book.reset(path)
    checkId.current++
    warn(undefined)
    aim({ path, line: 1, column: 1 })
    say('已载入核对过的版本，项目文件未改写。')
  }
  return (
    <section
      className="lypf-edit"
      ref={mount}
      aria-label="在此编辑"
      inert={!visible}
      onKeyDownCapture={(e) => {
        if (
          !(e.ctrlKey || e.metaKey) ||
          e.shiftKey ||
          e.altKey ||
          e.key.toLowerCase() !== 'g' ||
          e.nativeEvent.isComposing ||
          locked ||
          e.currentTarget.querySelector('.cm-panel')
        )
          return
        if (editorControl(mount.current, 'Mod-Alt-g')) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onKeyDown={(e) => {
        if (
          e.key !== 'Escape' ||
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          locked ||
          document.querySelector('dialog[open]') ||
          e.currentTarget.querySelector('.cm-panel,.cm-tooltip-autocomplete')
        )
          return
        e.preventDefault()
        e.stopPropagation()
        read()
      }}
    >
      <header className="lypf-edit-top">
        <button
          type="button"
          className="btn sm"
          title="返回预览，保留草稿 · Esc"
          aria-keyshortcuts="Escape"
          disabled={busy}
          onClick={read}
        >
          <BookOpen size={15} />
          预览
        </button>
        <small title="与编程台共用草稿，关闭预览不会删除未保存的修改">与编程台共用草稿</small>
        <IconButton
          label="查找与替换 · Ctrl+F"
          icon={Search}
          size={16}
          disabled={busy}
          onClick={() => editorControl(mount.current, 'Mod-f')}
        />
        {modified && (
          <IconButton
            label="核对并放弃本文件草稿"
            icon={RotateCcw}
            size={15}
            disabled={locked}
            onClick={() => inspect(true)}
          />
        )}
        <IconButton label="在编程台继续编辑" icon={Code2} size={16} disabled={busy} onClick={desk} />
      </header>
      {undoMerge && (
        <div className="lypf-edit-notice lypf-edit-merged" role="status">
          <span>{modified ? '草稿已更新，尚未保存。' : '已与保存版一致，文件未改写。'}</span>
          <button className="text-btn" type="button" disabled={locked} onClick={revertMerge}>
            撤销合并
          </button>
        </div>
      )}
      {conflict ? (
        <div className="lypf-warn" role="alert">
          {conflict === 'changed' ? '项目中有其他版本，已暂停保存。' : '无法读取已保存版，当前内容仍保留。'}
          <button type="button" className="text-btn" disabled={locked} onClick={() => inspect(false)}>
            {conflict === 'changed' ? '比较版本' : '重新检查'}
          </button>
        </div>
      ) : (
        !undoMerge &&
        status && (
          <div className="lypf-edit-notice" role="status">
            {status}
          </div>
        )
      )}
      <Editor
        workspace={work}
        tab={tab}
        target={target}
        cache={book.cache}
        save={save}
        selectionReader={selectionReader}
        singleFile={singleFile}
      />
      <footer className="lypf-edit-foot">
        <button
          type="button"
          className="lypf-edit-line"
          title="定位行号 · Ctrl+G"
          aria-keyshortcuts="Control+g Meta+g"
          disabled={busy}
          onClick={() => editorControl(mount.current, 'Mod-Alt-g')}
        >
          <b>
            {point && lastLine && lastLine > point.line
              ? '选区 · 第 ' + point.line + '–' + lastLine + ' 行'
              : point
                ? '第 ' + point.line + ' 行 · ' + point.column + ' 列'
                : '编辑中'}
          </b>
          <small>
            {access === 'write' ? '直接改' : '先确认'} ·{' '}
            {tab.base ? tab.base.eol.toUpperCase() + (tab.base.bom ? ' · BOM' : '') : '新文件'}
          </small>
        </button>
        {!ask && !conflict && modified && (
          <button className="btn sm" type="button" disabled={locked} onClick={() => submit(true)}>
            <FileDiff size={15} />
            差异
          </button>
        )}
        <button
          className="btn primary sm"
          aria-keyshortcuts="Control+s Meta+s"
          type="button"
          title={conflict ? '先检查已保存版本' : ask ? '审阅后保存本文件 · Ctrl+S' : '保存本文件 · Ctrl+S'}
          onClick={() => submit(false)}
          disabled={locked || (!modified && !conflict)}
        >
          {ask || conflict ? <FileDiff size={15} /> : <Save size={15} />}
          {conflict ? '核对版本' : ask ? '差异与保存' : '保存'}
        </button>
      </footer>
      {review && visible && (
        <ReviewChanges
          review={{ plan: review.plan, editor: true }}
          workspace={work}
          dismiss={dismiss}
          saved={saved}
          check={() => {
            try {
              writeReady(review.tab, review.access)
              return held.current === review.plan
            } catch {
              return false
            }
          }}
          locate={(name, line = 1, column = 1) => {
            if (name === path && work.active === review.tab) aim({ path, line, column })
          }}
        />
      )}
      {contrast && visible && (
        <CompareDraft
          data={contrast}
          close={() => compare(undefined)}
          copy={
            dirty(contrast.tab)
              ? async () => {
                  await verified(contrast)
                  await copyText(contrast.tab.text)
                }
              : undefined
          }
          restore={contrast.unavailable ? undefined : () => restore(contrast)}
          merge={{
            desktop: project.kind === 'desktop',
            refresh: () => recheck(contrast),
            apply: (text, line) => reconcile(contrast, text, line),
          }}
        />
      )}
    </section>
  )
}
