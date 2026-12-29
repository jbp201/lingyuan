import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Archive,
  Box,
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  CopyPlus,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileUp,
  ImageDown,
  ListOrdered,
  PackageOpen,
  Redo2,
  Settings2,
  Undo2,
  X,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../../ui/primitives'
import type { Imports } from '../geometry'
import type { SceneData, SaveFile } from '../scene'
import { catalogue, inventory, type Catalogue } from './catalogue'
import { clean, Measurement, Parts, Review, Setup, Steps, type Edit } from './Controls'
import { output, type Format } from './output'
import { pageCount, pageLimit, type Pages } from './pages'
import { plan as assemble, type Plan } from './plan'
import { decode, importLimit, start, type Recipe } from './recipe'
import { Viewer, type View } from './Viewer'
import { LinkPicker } from './LinkPicker'
import { linkParts, toggleMember, type Picks } from './links'
import './explode.css'

interface Props {
  scene: SceneData
  imports: Imports
  active?: string
  account: string
  save: SaveFile
  open: (id: string) => void
  close: () => void
}
const tabs = [
  ['setup', '布局', Settings2],
  ['steps', '步骤', ListOrdered],
  ['parts', '清单', Boxes],
  ['output', '交付', PackageOpen],
] as const
type Tab = (typeof tabs)[number][0]
type Message = { text: string; error?: boolean; open?: string }
const reason = (error: unknown) => (error instanceof Error ? error.message : '操作没有完成，请重试。')

type Run = (format: Format, pages?: Pages) => void
function GuideOptions({ steps, run }: { steps: number; run: Run }) {
  const [pages, set] = useState<Pages>({ from: 1, to: Math.min(steps, 12), phase: 'out', tips: false })
  const count = pageCount(pages)
  const options = Array.from({ length: steps }, (_, i) => (
    <option key={i} value={i + 1}>
      第 {i + 1} 步
    </option>
  ))
  return (
    <details className="lyex-guide">
      <summary>
        <FileText size={17} />
        逐步图解 PDF
        <ChevronDown size={16} />
      </summary>
      <div className="lyex-fields">
        <label className="lyex-wide">
          图解阶段
          <select
            value={pages.phase}
            onChange={(e) => set({ ...pages, phase: e.target.value as Pages['phase'] })}
          >
            <option value="out">拆解</option>
            <option value="back">复装 · 逆序</option>
            <option value="both">拆解与复装</option>
          </select>
        </label>
        <label>
          拆解起始步骤
          <select value={pages.from} onChange={(e) => set({ ...pages, from: Number(e.target.value) })}>
            {options}
          </select>
        </label>
        <label>
          拆解结束步骤
          <select value={pages.to} onChange={(e) => set({ ...pages, to: Number(e.target.value) })}>
            {options}
          </select>
        </label>
      </div>
      {pages.phase !== 'back' && (
        <label>
          <input
            type="checkbox"
            checked={pages.tips}
            onChange={(e) => set({ ...pages, tips: e.target.checked })}
          />
          附上手填拆解提示
        </label>
      )}
      <p className="lyex-hint">
        按拆解步骤选范围，复装取对应的逆序步骤。沿当前方向自动适应全程。每步一页，列前 5
        个组件，长说明会省略。
      </p>
      {(!count || count > pageLimit) && (
        <p className="lyex-warn">
          {count ? '单份最多 ' + pageLimit + ' 页，请缩小范围。' : '结束步骤要等于或晚于起始步骤。'}
        </p>
      )}
      <button
        className="lyex-primary"
        disabled={!count || count > pageLimit}
        onClick={() => run('pdf', pages)}
      >
        另存图解 · A4 横向 · {count} 页
      </button>
    </details>
  )
}

function Delivery({
  plan,
  recipe,
  title,
  name,
  edit,
  run,
  chooseFile,
}: {
  plan: Plan
  recipe: Recipe
  title: string
  name: (title: string) => void
  edit: Edit
  run: Run
  chooseFile: () => void
}) {
  const { scene } = plan.inventory
  return (
    <div className="lyex-body">
      <div className="lyex-heading">
        <h3>可编辑动作项目</h3>
      </div>
      <label>
        新项目名称
        <input
          value={title}
          maxLength={100}
          placeholder={scene.title.slice(0, 90) + ' · 拆解演示'}
          onChange={(e) => name(clean(e.target.value))}
        />
      </label>
      <button className="lyex-primary" disabled={!plan.clip} onClick={() => run('copy')}>
        <CopyPlus size={16} />
        保存动作副本
        <ChevronRight size={16} />
      </button>
      <p className="lyex-hint">
        原作品与原动作保留。副本只含本次范围和新动作，可从「作品」打开，在「动画」里编辑。
        {scene.assets.length > 0 && '所用内嵌模型会完整保留，可能含未显示的网格。'}
        编排参数、料号和说明请另存 JSON。
      </p>
      <button className="lyex-line" disabled={!plan.clip} onClick={() => run('project')}>
        <FileJson size={15} />
        另存明文项目 .ly3d
      </button>
      <div className="lyex-heading">
        <h3>导出文件</h3>
      </div>
      <Measurement recipe={recipe} edit={edit} />
      <p className="lyex-hint">请先确认单位。动画 GLB 自动换算为米，表格和编排沿用所选单位。</p>
      <Review plan={plan} />
      <div className="lyex-files">
        <button disabled={!plan.clip} onClick={() => run('zip')}>
          <Archive size={20} />
          <span>
            <strong>演示包 ZIP</strong>
            <small>一次保存以下四份文件和阅读指南</small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button disabled={!plan.clip} onClick={() => run('glb')}>
          <Box size={18} />
          <span>
            <strong>动画 GLB</strong>
            <small>带编号的三维节点 · 拆解、停留、复装</small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button disabled={!!plan.problem} onClick={() => run('xlsx')}>
          <FileSpreadsheet size={18} />
          <span>
            <strong>备料与工序 Excel</strong>
            <small>料项、逐件位置、步骤、核对说明</small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button onClick={() => run('png')}>
          <ImageDown size={18} />
          <span>
            <strong>当前帧 PNG</strong>
            <small>保留视角与编号设置，密集处省略部分引线</small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button disabled={!!plan.problem} onClick={() => run('recipe')}>
          <FileJson size={18} />
          <span>
            <strong>另存编排 JSON</strong>
            <small>带料号和提示，可在相应项目重新导入</small>
          </span>
          <ChevronRight size={17} />
        </button>
      </div>
      {plan.clip && <GuideOptions key={plan.steps} steps={plan.steps} run={run} />}
      <button className="lyex-line" onClick={chooseFile}>
        <FileUp size={15} />
        导入已有编排
      </button>
      <p className="lyex-hint">
        导出文件为明文，可能包含模型、项目和部件名、坐标、备注与编号。请在分享前核对本次范围和内容。
      </p>
    </div>
  )
}

function Room({ data, imports, active, account, save, open, close }: Props & { data: Catalogue }) {
  const [recipe, apply] = useState<Recipe>(() =>
    start({
      scope: data.groups.find((g) => g.part.id === active && g.pieces.length > 1)?.part.id,
      depth: 'groups',
      expanded: [],
    }),
  )
  const [saved, remember] = useState(recipe)
  const [tab, switchTab] = useState<Tab>('setup')
  const [choice, choose] = useState<{ id: string; piece?: string }>({ id: '' })
  const [title, name] = useState(data.scene.title.slice(0, 90) + ' · 拆解演示')
  const [large, present] = useState(false)
  const [picks, mark] = useState<Picks>()
  const [notice, say] = useState<Message>()
  const [pending, hold] = useState<{ next?: Recipe; project?: string }>()
  const [busy, report] = useState<{ text: string; writing?: boolean }>()
  const job = useRef<{ controller: AbortController; writing: boolean } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const viewer = useRef<View | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const history = useRef<{ past: Recipe[]; future: Recipe[]; merge?: string }>({ past: [], future: [] })
  const inv = useMemo(() => inventory(data, recipe.selection), [data, recipe.selection])
  const plan = useMemo(() => assemble(inv, recipe.settings), [inv, recipe.settings])
  const selected = plan.byUnit.has(choice.id) ? choice.id : undefined
  const piece =
    selected && choice.piece && inv.owner.get(choice.piece)?.id === selected ? choice.piece : undefined
  const popup = !!(pending || busy)
  function tabTo(next: Tab) {
    if (scroll.current) scroll.current.scrollTop = 0
    switchTab(next)
    if (next === 'output') viewer.current?.pause()
  }
  const edit: Edit = (value, merge) => {
    const state = history.current
    if (!merge || state.merge !== merge) {
      state.past.push(recipe)
      if (state.past.length > 40) state.past.shift()
    }
    state.merge = merge
    state.future = []
    apply(value)
    say(undefined)
  }
  function restore(back: boolean) {
    const state = history.current
    const prior = (back ? state.past : state.future).pop()
    if (!prior) return
    const target = back ? state.future : state.past
    target.push(recipe)
    state.merge = undefined
    apply(prior)
    say(undefined)
  }
  function select(id: string, piece?: string) {
    viewer.current?.pause()
    choose({ id, piece })
  }
  function begin() {
    viewer.current?.seek(plan.spread)
    const initial = selected && plan.byUnit.get(selected)?.unit.actors.length === 1 ? [selected] : []
    mark({ ids: new Set(initial) })
  }
  function finish(name: string) {
    if (!picks) return
    const result = linkParts(recipe, plan, picks.ids, name)
    edit(result.recipe)
    choose({ id: result.id })
    mark(undefined)
  }
  function pick(id: string, piece?: string) {
    if (picks) {
      viewer.current?.pause()
      if (plan.byUnit.get(id)?.unit.actors.length === 1) mark(toggleMember(picks, id))
      return
    }
    select(id, piece)
    tabTo(piece ? 'parts' : 'steps')
  }
  function chooseFile() {
    viewer.current?.pause()
    file.current?.click()
  }
  function request(project?: string) {
    if (job.current) return
    if (pending) {
      hold(undefined)
      return
    }
    if (large) {
      present(false)
      return
    }
    if (picks) {
      mark(undefined)
      return
    }
    viewer.current?.pause()
    if (recipe !== saved) hold({ project })
    else if (project) open(project)
    else close()
  }

  useEffect(
    () => () => {
      job.current?.controller.abort()
      job.current = null
    },
    [],
  )
  async function read(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0]
    event.currentTarget.value = ''
    if (!picked || job.current) return
    const task = { controller: new AbortController(), writing: false }
    job.current = task
    report({ text: '核对项目层级和操作组件' })
    try {
      if (picked.size > importLimit) throw new Error('编排 JSON 不应超过 4 MiB。')
      const raw = await picked.text()
      if (task.controller.signal.aborted) return
      const next = decode(raw, data)
      hold({ next })
      say(undefined)
    } catch (err) {
      if (!task.controller.signal.aborted) say({ error: true, text: reason(err) })
    } finally {
      if (job.current === task) {
        job.current = null
        report(undefined)
      }
    }
  }
  async function run(format: Format, pages?: Pages) {
    if (job.current) return
    const task = { controller: new AbortController(), writing: false }
    job.current = task
    const { signal } = task.controller
    viewer.current?.pause()
    hold(undefined)
    say(undefined)
    report({ text: '准备文件' })
    const progress = async (text: string, writing = false) => {
      if (signal.aborted) throw new DOMException('已停止准备', 'AbortError')
      task.writing = writing
      report({ text, writing })
      await new Promise((resolve) => setTimeout(resolve, 24))
      if (signal.aborted) throw new DOMException('已停止准备', 'AbortError')
    }
    try {
      let note = ''
      const card = await output(format, {
        view: viewer.current,
        plan,
        recipe,
        imports,
        account,
        save,
        progress,
        title,
        pages,
        signal,
        warn: (message) => {
          note = message
        },
      })
      if (signal.aborted) return
      if (card) say({ text: '动作副本已保存在本机作品中。', open: card.id })
      else {
        if (format === 'zip' || format === 'recipe') {
          history.current.merge = undefined
          remember(recipe)
        }
        say({ text: '已交给系统保存。' + (note || '原作品保持不变。') })
      }
    } catch (err) {
      if (job.current === task)
        say(
          signal.aborted || (err instanceof Error && err.name === 'AbortError')
            ? { text: '已取消，本次编排保留。' }
            : { error: true, text: reason(err) },
        )
    } finally {
      if (job.current === task) {
        job.current = null
        report(undefined)
      }
    }
  }
  const detail = { plan, recipe, edit, piece, selected, view: () => viewer.current, select, open: pick }
  return (
    <Modal title="部件拆解" close={() => request()} wide extra="lyex-room">
      <input type="file" hidden ref={file} accept=".json,application/json" onChange={read} />
      <div className="lyex-main" data-large={large} inert={popup}>
        <Viewer
          api={viewer}
          imports={imports}
          plan={plan}
          notes={recipe.notes}
          selected={picks ? undefined : selected}
          piece={picks ? undefined : piece}
          picks={picks?.ids}
          pick={pick}
          large={large}
          expand={() => present(!large)}
        />
        <aside className="lyex-side">
          {picks ? (
            <LinkPicker
              plan={plan}
              picks={picks}
              change={mark}
              commit={finish}
              toggle={(id) => pick(id)}
              focus={(id) => viewer.current?.focus(id)}
              cancel={() => mark(undefined)}
            />
          ) : (
            <>
              <div className="lyex-stats">
                <span>
                  <b>{inv.units.length}</b> 组件
                </span>
                <span>
                  <b>{inv.items.length}</b> 料项
                </span>
                <span>
                  <b>{inv.pieces.length}</b> 件
                </span>
                <i />
                <IconButton
                  label="撤销编排"
                  icon={Undo2}
                  size={16}
                  disabled={!history.current.past.length}
                  onClick={() => restore(true)}
                />
                <IconButton
                  label="重做编排"
                  icon={Redo2}
                  size={16}
                  disabled={!history.current.future.length}
                  onClick={() => restore(false)}
                />
              </div>
              <nav className="lyex-tabs" aria-label="拆解工作区">
                {tabs.map(([id, label, Icon]) => (
                  <button key={id} aria-pressed={id === tab} onClick={() => tabTo(id)}>
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </nav>
              {notice && (
                <div
                  role={notice.error ? 'alert' : 'status'}
                  className="lyex-notice"
                  data-error={notice.error}
                >
                  <span>{notice.text}</span>
                  {notice.open && (
                    <button className="lyex-line" onClick={() => request(notice.open)}>
                      打开副本
                    </button>
                  )}
                  <IconButton label="收起消息" icon={X} size={15} onClick={() => say(undefined)} />
                </div>
              )}
              <div className="lyex-scroll" ref={scroll}>
                {tab === 'setup' && (
                  <Setup
                    data={data}
                    recipe={recipe}
                    plan={plan}
                    edit={edit}
                    chooseFile={chooseFile}
                    steps={() => tabTo('steps')}
                  />
                )}
                {tab === 'steps' && <Steps {...detail} begin={begin} />}
                {tab === 'parts' && <Parts {...detail} />}
                {tab === 'output' && (
                  <Delivery
                    title={title}
                    name={name}
                    plan={plan}
                    recipe={recipe}
                    edit={edit}
                    run={run}
                    chooseFile={chooseFile}
                  />
                )}
              </div>
            </>
          )}
        </aside>
      </div>
      {popup && (
        <div className="lyex-mask">
          {busy ? (
            <div role="status" className="lyex-prompt">
              <h3>
                <Spinner />
                {busy.text}
              </h3>
              {!busy.writing && (
                <button className="lyex-line" onClick={() => job.current?.controller.abort()}>
                  停止准备
                </button>
              )}
            </div>
          ) : pending?.next ? (
            <div className="lyex-prompt" role="alertdialog" aria-label="导入编排">
              <h3>
                <Check size={18} />
                已匹配当前图层
              </h3>
              <p>
                导入会替换面板里的布局、次序和备注。已按当前造型与锁定状态重新计算，请核对行程和用料。可用「撤销编排」返回。
              </p>
              <div className="lyex-actions">
                <button onClick={() => hold(undefined)}>取消</button>
                <button
                  className="lyex-primary"
                  onClick={() => {
                    const value = pending.next!
                    edit(value)
                    remember(value)
                    hold(undefined)
                    choose({ id: '' })
                    tabTo('setup')
                  }}
                >
                  应用编排
                </button>
              </div>
            </div>
          ) : (
            <div className="lyex-prompt" role="alertdialog" aria-label="保留本次编排">
              <h3>需要保留本次编排吗？</h3>
              <p>关闭后，未另存的操作设置、料号和提示将丢失。已保存的动作副本和原作品均保留。</p>
              <div className="lyex-actions">
                <button onClick={() => hold(undefined)}>继续编辑</button>
                <button onClick={() => (pending?.project ? open(pending.project) : close())}>
                  {pending?.project ? '放弃编排并打开副本' : '放弃编排并关闭'}
                </button>
                <button className="lyex-primary" disabled={!!plan.problem} onClick={() => run('recipe')}>
                  另存编排
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

export default function Explode(props: Props) {
  const result = useMemo(() => {
    try {
      return { data: catalogue(props.scene, props.imports) }
    } catch (error) {
      return { error: reason(error) }
    }
  }, [props.scene, props.imports])
  if (!result.data?.roots.length)
    return (
      <Modal title="部件拆解" close={props.close}>
        <p role="alert">
          {result.error || '当前没有可见网格。请在图层中显示部件，或添加包含两个以上可见网格的模型后再试。'}
        </p>
      </Modal>
    )
  return <Room {...props} data={result.data} />
}
