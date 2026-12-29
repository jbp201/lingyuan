import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Box,
  Boxes,
  Clapperboard,
  ChevronDown,
  Download,
  FileUp,
  Layers3,
  PackageOpen,
  Plus,
  Redo2,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  X,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import { type CreativeProps, type SceneData, branchFlag } from './scene'
import { SceneEditor } from './editor'
import { loadScene, lastScene, newScene, rememberScene, type Project } from './library'
import { disposeImports, loadImports, openFiles, type Opened } from './io'
import { parseScene } from './parse'
import { presets } from './presets'
import { StageView, modes, type Controls } from './StageView'
import { Layers, PartsPalette, type AddShape } from './Layers'
import { PartProperties, SceneProperties } from './Properties'
import { Collection, ExportMenu, GenerateMenu } from './ProjectDialogs'
import type { Stage } from './stage'
import { useMotion } from './motion-session'
import { MotionTimeline } from './MotionTimeline'
import { MotionProperties } from './MotionProperties'
import './creative.css'
import './modelling.css'
import './motion.css'

export type { CreativeProps, CreativeRequest, SceneData } from './scene'

const Explode = lazy(() => import('./explode'))
type Sheet = 'library' | 'generate' | 'export' | 'explode'
type Panel = 'layers' | 'parts' | 'edit' | 'scene'
const panels = [
  ['layers', '图层', Layers3],
  ['parts', '部件', Plus],
  ['edit', '属性', SlidersHorizontal],
  ['scene', '环境', Sun],
] as const
type OpenMode = 'open' | 'create' | 'copy' | 'insert'
type Open = (
  source: () => Promise<{ project: Project; imports: Opened['imports'] }>,
  mode?: OpenMode,
  drop?: ReturnType<Stage['dropPosition']>,
) => Promise<void>
type ViewProps = Pick<CreativeProps, 'saveFile' | 'scope' | 'generate'> & {
  editor: SceneEditor
  open: Open
  busy: boolean
  warn: (message: string) => void
}

function message(error: unknown) {
  return error instanceof Error ? error.message : '操作未完成，请重试。'
}

function Workbench({ editor, scope, open, busy, saveFile, generate, warn }: ViewProps) {
  const state = useSyncExternalStore(editor.subscribe, editor.getState)
  const active = editor.active
  const file = useRef<HTMLInputElement>(null)
  const insert = useRef(false)
  const chooseFile = (merge = false) => {
    insert.current = merge
    file.current?.click()
  }
  const stage = useRef<Stage | null>(null)
  const inspector = useRef<HTMLDivElement>(null)
  const motion = useMotion(editor, stage, warn)
  const [exportAction, chooseExportAction] = useState<string>()
  const root = useRef<HTMLDivElement>(null)
  const [sheet, show] = useState<Sheet>()
  const [panel, focus] = useState<Panel>()
  const [controls, adjust] = useState<Controls>({
    mode: 'orbit',
    local: false,
    snap: false,
    spin: false,
    wire: false,
  })
  const update = (value: Partial<Controls>) => adjust((previous) => ({ ...previous, ...value }))
  const run = (action: () => unknown) => {
    void Promise.resolve()
      .then(action)
      .catch((reason) => warn(message(reason)))
  }
  const close = () => show(undefined)
  const disabled = !active || branchFlag(active, state.scene.parts, 'locked')
  useEffect(() => {
    if (inspector.current) inspector.current.scrollTop = 0
  }, [active?.id, motion.visible])
  const small = () => (root.current?.clientWidth ?? window.innerWidth) < 820
  useEffect(() => {
    if (motion.playing && small()) focus(undefined)
  }, [motion.playing])
  function toggleAnimation() {
    focus(undefined)
    update({ mode: 'orbit', spin: false })
    if (motion.visible) motion.close()
    else motion.open()
  }
  function exportMenu(clipId?: string) {
    motion.pause()
    chooseExportAction(clipId)
    show('export')
  }
  function explode() {
    motion.pause()
    update({ spin: false })
    show('explode')
  }
  function history(redo = false) {
    motion.pause()
    if (redo) editor.redo()
    else editor.undo()
  }
  const select = (id?: string) => {
    motion.pause()
    editor.select(id)
    if (!id) update({ mode: 'orbit' })
    if (id && controls.spin) update({ spin: false })
    if (!small()) focus(id ? 'edit' : 'scene')
  }
  const add: AddShape = (kind) =>
    run(() => {
      motion.pause()
      editor.add(kind, stage.current?.dropPosition())
      update({ mode: 'translate', spin: false })
      focus(small() ? undefined : 'edit')
    })
  const save = () =>
    run(async () => {
      const cover = stage.current?.capture(false, true).toDataURL('image/webp', 0.8)
      await editor.save(cover)
    })
  useEffect(() => {
    const back = (event: Event) => {
      if (
        event.defaultPrevented ||
        sheet ||
        (!panel && !motion.visible) ||
        !small() ||
        document.querySelector('dialog[open]')
      )
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (panel) focus(undefined)
      else toggleAnimation()
    }
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        busy ||
        sheet ||
        event.isComposing ||
        document.querySelector('dialog[open]') ||
        !root.current?.getClientRects().length
      )
        return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('input:not([data-motion-scrub]),textarea,select,[contenteditable]')
      )
        return
      const k = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (k === 's') save()
        else if (k === 'z' && !event.shiftKey) history()
        else if (k === 'y' || (k === 'z' && event.shiftKey)) history(true)
        else if (k === 'd' && active) {
          motion.pause()
          run(() => editor.duplicate())
        } else return
      } else if (motion.visible && k === ' ') {
        if (!event.repeat) motion.toggle()
      } else if (motion.visible && k === 'k') motion.addKey()
      else if (motion.visible && k === 'delete') motion.deleteKey()
      else if (motion.visible && (k === 'arrowleft' || k === 'arrowright')) {
        if (event.shiftKey) motion.jump(k === 'arrowleft')
        else motion.seek(motion.live.current + (k === 'arrowleft' ? -1 : 1))
      } else if (motion.visible && (k === 'home' || k === 'end'))
        motion.seek(k === 'home' ? 0 : (motion.clip?.frames ?? 0))
      else if (k === 'f') stage.current?.focus(active?.id)
      else if (k === 'delete' && !disabled) editor.remove()
      else if (k === 'escape') {
        if (panel && small()) focus(undefined)
        else if (motion.visible) toggleAnimation()
        else {
          focus(undefined)
          select(undefined)
        }
      } else {
        const tool = modes.find((row) => row.shortcut.toLowerCase() === k)
        if (!tool || (tool.key !== 'orbit' && disabled)) return
        update({ mode: tool.key, spin: false })
      }
      event.preventDefault()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('lingyuan:back', back, true)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('lingyuan:back', back, true)
    }
  })
  function create(scene: SceneData, mode: 'copy' | 'create' = 'create') {
    close()
    void open(async () => ({ project: newScene(scene), imports: await loadImports(scene) }), mode)
  }
  function load(id: string) {
    close()
    if (id === editor.id) return
    void open(async () => {
      const project = await loadScene(scope, id)
      return { project, imports: await loadImports(project.scene) }
    })
  }
  function loadFiles(files: File[]) {
    if (!files.length) return
    const merge = insert.current
    if (merge) {
      update({ mode: 'translate', spin: false })
      focus(small() ? undefined : 'edit')
    }
    void open(
      async () => {
        const imported = await openFiles(files)
        return { project: newScene(imported.scene), imports: imported.imports }
      },
      merge ? 'insert' : 'create',
      merge ? stage.current?.dropPosition() : undefined,
    )
  }
  const layers = panel === 'parts' ? 'parts' : 'layers'
  const right = panel === 'scene' || !active ? 'scene' : 'edit'
  const stateText = {
    new: '模板未保存',
    saving: '保存中…',
    dirty: '有修改',
    saved: '已存本机',
    failed: '保存失败',
  }[state.status]
  return (
    <div
      className="lyg-workbench"
      ref={root}
      data-current-panel={panel ?? ''}
      data-animating={motion.visible}
    >
      <input
        type="file"
        hidden
        ref={file}
        accept=".glb,.obj,.mtl,.zip,.json,.ly3d"
        multiple
        onChange={(e) => {
          loadFiles(Array.from(e.target.files ?? []))
          e.currentTarget.value = ''
        }}
      />
      <header className="lyg-top">
        <button
          className="lyg-library-trigger"
          title="我的创作与模板"
          aria-label="我的创作与模板"
          onClick={() => {
            motion.pause()
            show('library')
          }}
          data-open-scenes=""
        >
          <Boxes size={18} />
          <span>作品</span>
          <ChevronDown size={13} />
        </button>
        <input
          key={state.scene.title}
          aria-label="项目名称"
          className="lyg-title"
          maxLength={100}
          defaultValue={state.scene.title}
          onBlur={(e) => {
            editor.rename(e.currentTarget.value)
            e.currentTarget.value = editor.scene.title
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <small>{stateText}</small>
        <div className="lyg-action-group">
          <IconButton icon={Undo2} label="撤销" disabled={!state.canUndo} onClick={() => history()} />
          <IconButton icon={Redo2} label="重做" disabled={!state.canRedo} onClick={() => history(true)} />
          <i />
          <IconButton
            icon={Save}
            label="保存到本机"
            onClick={save}
            disabled={busy || state.status === 'saving'}
          />
          <IconButton
            icon={FileUp}
            label="新项目导入 GLB、OBJ、MTL、ZIP 或场景文件"
            onClick={() => {
              motion.pause()
              chooseFile()
            }}
            disabled={busy}
          />
          <button
            className="lyg-animation-trigger lyg-desktop"
            title="动画时间轴"
            aria-label="动画时间轴"
            aria-pressed={motion.visible}
            onClick={toggleAnimation}
          >
            <Clapperboard size={16} />
            动画
            {!!state.scene.animations?.length && <b>{state.scene.animations.length}</b>}
          </button>
          <button
            className="lyg-animation-trigger lyg-desktop"
            title="部件拆解"
            aria-label="部件拆解"
            disabled={busy}
            onClick={explode}
          >
            <PackageOpen size={16} />
            拆解
          </button>
          <button
            className="lyg-generate"
            title="用灵元创建场景"
            aria-label="用灵元创建场景"
            onClick={() => {
              motion.pause()
              show('generate')
            }}
          >
            <Sparkles size={16} />
            <span>灵元生成</span>
          </button>
          <button
            className="lyg-export"
            title="导出作品"
            aria-label="导出作品"
            onClick={() => exportMenu()}
            disabled={busy}
          >
            <Download size={16} />
            <span>导出</span>
          </button>
        </div>
      </header>
      {state.warning && (
        <p className="lyg-error" role="alert">
          {state.warning}
        </p>
      )}
      <div className="lyg-studio">
        <aside className="lyg-navigator" data-open={panel === 'layers' || panel === 'parts'}>
          <div className="lyg-segments">
            <button
              aria-pressed={layers === 'layers'}
              onClick={() => {
                motion.pause()
                focus('layers')
              }}
            >
              <Layers3 size={15} />
              图层 <small>{state.scene.parts.length}</small>
            </button>
            <button
              aria-pressed={layers === 'parts'}
              onClick={() => {
                motion.pause()
                focus('parts')
              }}
            >
              <Plus size={15} />
              添加部件
            </button>
            <button className="lyg-dismiss" aria-label="收起" onClick={() => focus(undefined)}>
              <X size={16} />
            </button>
          </div>
          <div className="lyg-scroll">
            {layers === 'parts' ? (
              <PartsPalette
                add={add}
                insert={() => chooseFile(true)}
                insertProp={(source) =>
                  run(() => {
                    editor.insert(source, new Map(), stage.current?.dropPosition())
                    update({ mode: 'translate', spin: false })
                    focus(small() ? undefined : 'edit')
                  })
                }
              />
            ) : (
              <Layers
                editor={editor}
                add={add}
                focus={(id) => stage.current?.focus(id)}
                onPick={
                  motion.visible
                    ? () => {
                        motion.pause()
                        focus(small() ? undefined : 'edit')
                      }
                    : undefined
                }
              />
            )}
          </div>
          <div className="lyg-tip lyg-desktop">
            {motion.visible ? <Clapperboard size={16} /> : <Box size={16} />}
            {motion.visible ? (
              <span>
                空格播放，方向键逐帧，K 记帧
                <br />
                拖动菱形可调整关键帧时间
              </span>
            ) : (
              <span>
                双击图层聚焦物体
                <br />
                选中分组后可在组内添加部件
              </span>
            )}
          </div>
        </aside>
        <StageView
          editor={editor}
          controls={
            motion.visible
              ? { ...controls, spin: false, mode: motion.playing || !motion.clip ? 'orbit' : controls.mode }
              : controls
          }
          update={update}
          move={motion.moveObject}
          animation={motion.visible}
          clip={motion.clip}
          frame={motion.frame}
          playing={motion.playing}
          stage={stage}
          select={select}
          failed={warn}
          focusProps={() => focus('edit')}
        />
        <aside className="lyg-inspector" data-open={panel === 'edit' || panel === 'scene'}>
          <div className="lyg-segments">
            <button
              aria-pressed={right === 'edit'}
              disabled={!active}
              onClick={() => {
                motion.pause()
                focus('edit')
              }}
            >
              <SlidersHorizontal size={15} />
              {motion.visible ? '姿态' : '属性'}
            </button>
            <button aria-pressed={right === 'scene'} onClick={() => focus('scene')}>
              <Sun size={15} />
              环境
            </button>
            <button className="lyg-dismiss" aria-label="收起" onClick={() => focus(undefined)}>
              <X size={16} />
            </button>
          </div>
          <div className="lyg-scroll" ref={inspector}>
            {active && right === 'edit' && motion.visible ? (
              <MotionProperties
                key={motion.clip?.id + '@' + active.id + '@' + motion.frame}
                editor={editor}
                stage={stage}
                session={motion}
              />
            ) : active && right === 'edit' ? (
              <PartProperties
                key={active.id}
                editor={editor}
                stage={stage}
                item={active}
                run={run}
                steps={controls.steps}
                chooseSteps={(steps) => update({ steps, snap: true })}
              />
            ) : (
              <SceneProperties editor={editor} stage={stage} />
            )}
          </div>
        </aside>
      </div>
      {motion.visible && (
        <MotionTimeline
          editor={editor}
          stage={stage}
          session={motion}
          close={toggleAnimation}
          pose={() => focus('edit')}
          addPart={() => focus('parts')}
          exportClip={() => exportMenu(motion.clip?.id)}
        />
      )}
      <nav className="lyg-bottom">
        {panels.map(([id, name, Icon]) => (
          <button
            key={id}
            disabled={id === 'edit' && !active}
            aria-pressed={panel === id}
            onClick={() => {
              motion.pause()
              focus(id === panel ? undefined : id)
            }}
          >
            <Icon size={18} />
            {motion.visible && id === 'edit' ? '姿态' : name}
          </button>
        ))}
        <button
          onClick={() => (motion.visible && panel ? focus(undefined) : toggleAnimation())}
          aria-label="动画时间轴"
          aria-pressed={motion.visible && !panel}
        >
          <Clapperboard size={18} />
          动画
        </button>
        <button onClick={explode} aria-label="部件拆解" disabled={busy}>
          <PackageOpen size={18} />
          拆解
        </button>
      </nav>
      {sheet === 'library' && (
        <Collection
          current={editor.id}
          scope={scope}
          close={close}
          create={create}
          open={load}
          importFile={() => {
            close()
            chooseFile()
          }}
          copy={() =>
            create({ ...editor.scene, title: (editor.scene.title + ' 副本').slice(0, 100) }, 'copy')
          }
        />
      )}
      {sheet === 'generate' && <GenerateMenu close={close} generate={generate} create={create} />}
      {sheet === 'explode' && (
        <Suspense
          fallback={
            <Modal title="部件拆解" close={close}>
              <Spinner /> 准备预览…
            </Modal>
          }
        >
          <Explode
            scene={state.scene}
            imports={editor.imports}
            account={scope}
            active={active?.id}
            save={saveFile}
            open={load}
            close={close}
          />
        </Suspense>
      )}
      {sheet === 'export' && (
        <ExportMenu editor={editor} stage={stage} save={saveFile} close={close} clipId={exportAction} />
      )}
    </div>
  )
}

function Studio(props: CreativeProps) {
  const { scope, request } = props
  const [current, mount] = useState<SceneEditor>()
  const [busy, loading] = useState(false)
  const [error, warn] = useState('')
  const ticket = useRef(0)
  const session = useRef<SceneEditor | undefined>(undefined)
  const changing = useRef<Promise<void> | undefined>(undefined)
  const open: Open = (load, mode, drop) => (changing.current = replace(load, mode, drop))
  const replace: Open = async (load, mode = 'open', drop) => {
    const id = ++ticket.current
    loading(true)
    warn('')
    try {
      if (mode !== 'copy' || session.current?.getState().status !== 'failed') await session.current?.flush()
      if (ticket.current !== id) return
      const { project, imports } = await load()
      if (ticket.current !== id) {
        disposeImports(imports)
        return
      }
      if (mode === 'insert' && session.current) {
        try {
          session.current.insert(project.scene, imports, drop)
        } catch (error) {
          disposeImports(imports)
          throw error
        }
        await session.current.flush()
        return
      }
      const next = new SceneEditor(scope, project, imports)
      try {
        if (mode !== 'open') await next.save()
        else if (project.revision) await rememberScene(scope, project.id)
      } catch (reason) {
        next.dispose()
        throw reason
      }
      if (ticket.current !== id) {
        next.dispose()
        return
      }
      session.current?.dispose()
      session.current = next
      mount(next)
    } catch (reason) {
      if (ticket.current === id) {
        warn(message(reason))
        if (!session.current) {
          session.current = new SceneEditor(scope, newScene(presets[0].build()), new Map())
          mount(session.current)
        }
      }
    } finally {
      if (ticket.current === id) loading(false)
    }
  }
  useEffect(() => {
    if (!request && session.current) return
    const promise = open(
      async () => {
        let project: Project
        if (request && 'projectId' in request) project = await loadScene(scope, request.projectId)
        else if (request) {
          const scene = parseScene(request.json)
          if (request.title) scene.title = request.title.trim().slice(0, 100) || scene.title
          project = newScene(scene)
        } else project = (await lastScene(scope)) ?? newScene(presets[0].build())
        return { project, imports: await loadImports(project.scene) }
      },
      request && 'json' in request ? 'create' : 'open',
    )
    const id = ticket.current
    void promise.then(() => {
      if (request && ticket.current === id) props.onConsumed?.()
    })
  }, [scope, request?.id])
  useEffect(() => {
    const commitField = () => {
      const field = document.activeElement
      if (field instanceof HTMLInputElement && field.closest('[data-creative-studio]')) field.blur()
    }
    const closing = (event: Event) => {
      commitField()
      const { waitUntil } = (event as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail
      waitUntil(Promise.resolve(changing.current).then(() => session.current?.flush()))
    }
    const save = () => {
      if (document.hidden) commitField()
      void session.current?.flush().catch(() => undefined)
    }
    window.addEventListener('lingyuan:flush', closing)
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', save)
    return () => {
      ++ticket.current
      save()
      session.current?.dispose()
      session.current = undefined
      window.removeEventListener('lingyuan:flush', closing)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', save)
    }
  }, [])
  return (
    <div className="lyg-root" data-creative-studio="">
      {error && (
        <div role="alert" className="lyg-error">
          <span>{error}</span>
          <IconButton label="关闭" icon={X} onClick={() => warn('')} />
        </div>
      )}
      {current && (
        <Workbench
          key={current.id}
          editor={current}
          scope={scope}
          open={open}
          busy={busy}
          warn={warn}
          generate={props.generate}
          saveFile={props.saveFile}
        />
      )}
      {busy && (
        <div className="lyg-loading" role="status">
          <Spinner />
          正在读取场景…
        </div>
      )}
    </div>
  )
}

export default function Creative(props: CreativeProps) {
  return <Studio key={props.scope} {...props} />
}
