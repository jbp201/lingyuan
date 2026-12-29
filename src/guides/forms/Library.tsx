import { useRef, useState, useEffect } from 'react'
import {
  ArrowRight,
  BookCopy,
  Braces,
  ClipboardList,
  Copy,
  Download,
  FolderOpen,
  Grid2X2,
  PenLine,
  Pin,
  PinOff,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react'
import { scope, saveLocal, toast, update, useData, useUI, warn } from '../../core/app'
import { builtin, skillById } from '../../core/skills'
import { platform } from '../../platform'
import { Confirm, Empty, IconButton } from '../../ui/primitives'
import Designer from './Designer'
import Fill, { OutputList } from './Fill'
import { exportPattern, unpackPattern, type Pattern } from './model'
import { templates } from './presets'
import './forms.css'

type Panel =
  | { mode: 'fill' | 'remove' | 'export' | 'device'; item: Pattern }
  | { mode: 'edit' | 'import'; item?: Pattern }
async function transfer(item: Pattern, send: boolean) {
  const compatible = builtin.some((s) => s.id === item.role)
  const filename = item.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || '灵元模板'
  if (send) {
    const owner = scope()
    const { beginSend } = await import('../../ui/Reach')
    if (scope() === owner)
      beginSend({
        file: new File([exportPattern(item, compatible)], filename + '.lytask.json', {
          type: 'application/json',
        }),
      })
    return
  }
  return platform.saveFile(
    filename + '.lytask.json',
    'application/json',
    new TextEncoder().encode(exportPattern(item, compatible)),
  )
}
const group = (pattern: Pattern) => skillById(pattern.role)?.group || '待关联'

export default function FormLibrary() {
  const list = useData((s) => s.taskForms)
  const focus = useUI((s) => s.focusForm)
  const [filter, choose] = useState('全部')
  const [search, find] = useState('')
  const [panel, show] = useState<Panel>()
  useEffect(() => {
    if (!focus) return
    if (focus === '@templates') {
      useUI.setState({ focusForm: undefined })
      return
    }
    const item = list.find((t) => t.id === focus) || templates.find((t) => t.id === focus)
    if (item) show({ mode: 'fill', item })
    useUI.setState({ focusForm: undefined })
  }, [list, focus])
  const file = useRef<HTMLInputElement>(null)
  const all = [...list]
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated)
    .concat(templates)
  const tags = ['全部', '我的模板', ...new Set(all.map(group))]
  const words = search.toLocaleLowerCase().trim().split(/\s+/)
  const visible = all.filter((item) => {
    const own = list.includes(item)
    if (filter === '我的模板' ? !own : filter !== '全部' && group(item) !== filter) return false
    const bag = [item.title, item.roleName, group(item), item.form.topic, ...item.fields.map((v) => v.name)]
      .join(' ')
      .toLocaleLowerCase()
    return words.every((t) => bag.includes(t))
  })
  const reset = () => {
    choose('全部')
    find('')
  }
  const close = () => show(undefined)
  const edit = (item: Pattern, copy = false) => {
    const target = copy
      ? { ...item, title: (item.title + ' · 副本').slice(0, 56), pinned: false, id: '' }
      : item
    show({ mode: 'edit', item: target })
  }
  const pin = (item: Pattern) => {
    update((s) => ({
      taskForms: s.taskForms.map((t) =>
        t.id === item.id ? { ...t, pinned: !t.pinned, updated: Date.now() } : t,
      ),
    }))
    void saveLocal()
      .then(() => toast(item.pinned ? '已从工作台取消固定。' : '已固定到工作台。'))
      .catch(warn)
  }
  const take = async (input: File) => {
    const owner = scope()
    if (input.size > 120 * 1024) throw Error('请选择 120 KB 以内的灵元任务模板。')
    const raw = unpackPattern(await input.text())
    if (scope() !== owner) return
    show({
      mode: 'import',
      item: { ...raw, id: '', pinned: false, role: builtin.some((s) => s.id === raw.role) ? raw.role : '' },
    })
  }
  const saved = () => {
    choose('我的模板')
    find('')
  }
  return (
    <div className="ly-form-library">
      <div className="ly-form-intro">
        <div>
          <h2>常做的事，只填变化的部分</h2>
          <p>复用写作要求和交付格式。本次的附件和项目单独选择。</p>
        </div>
        <div className="row wrap">
          <input
            type="file"
            accept=".json,application/json"
            hidden
            ref={file}
            onChange={(e) => {
              const input = e.target.files?.[0]
              e.target.value = ''
              if (input) void take(input).catch(warn)
            }}
          />
          <button className="btn sm" onClick={() => file.current?.click()}>
            <Upload size={15} />
            导入模板
          </button>
          <button className="btn primary sm" onClick={() => show({ mode: 'edit' })}>
            <Plus size={15} />
            新建模板
          </button>
        </div>
      </div>
      <div className="row spread wrap skill-filters">
        <div className="categories">
          {tags.map((t) => (
            <button key={t} data-active={t === filter} onClick={() => choose(t)}>
              {t}
              {t === '我的模板' ? ' ' + list.length : ''}
            </button>
          ))}
        </div>
        <div className="search-box">
          <Search size={16} />
          <input
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
            placeholder={'搜索 ' + all.length + ' 份任务模板'}
            aria-label="搜索任务模板"
          />
        </div>
      </div>
      {!visible.length && (
        <Empty
          icon={filter === '我的模板' ? FolderOpen : Grid2X2}
          title={
            filter === '我的模板' && !search
              ? '可从任一任务单保存模板，或复制一份内置模板。'
              : '没有相符的任务模板'
          }
          action={
            <button className="btn" onClick={reset}>
              全部模板
            </button>
          }
        />
      )}
      <div className="ly-form-grid">
        {visible.map((item) => {
          const personal = list.includes(item)
          const role = skillById(item.role)
          return (
            <article key={item.id} className="ly-form-card" data-own={personal} data-kind={group(item)}>
              <button className="ly-form-open" onClick={() => show({ mode: 'fill', item })}>
                <span className="ly-form-source">
                  {personal ? <BookCopy size={16} /> : <ClipboardList size={16} />}
                  {personal ? '我的模板' : group(item)}
                  {item.pinned && <Pin size={13} />}
                  <span>{role?.name || '需重新关联技能'}</span>
                </span>
                <b>{item.title}</b>
                <div className="ly-form-blanks">
                  <Braces size={15} />
                  <span>
                    {item.fields.length ? item.fields.map((v) => v.name).join('、') : '按固定要求准备'}
                  </span>
                </div>
                <OutputList item={item} />
              </button>
              <footer>
                <div className="row">
                  {personal && (
                    <IconButton
                      icon={item.pinned ? PinOff : Pin}
                      size={15}
                      label={item.pinned ? '取消固定模板' : '固定模板到工作台'}
                      onClick={() => pin(item)}
                    />
                  )}
                  <IconButton
                    icon={personal ? PenLine : Copy}
                    size={15}
                    label={personal ? '编辑模板' : '复制为个人模板'}
                    onClick={() => edit(item, !personal)}
                  />
                  {personal && (
                    <>
                      <IconButton
                        icon={Send}
                        size={15}
                        label="发送模板到配对设备"
                        onClick={() => show({ mode: 'device', item })}
                      />
                      <IconButton
                        icon={Download}
                        size={15}
                        label="导出任务模板"
                        onClick={() => show({ mode: 'export', item })}
                      />
                      <IconButton
                        icon={Trash2}
                        size={15}
                        label="删除任务模板"
                        onClick={() => show({ mode: 'remove', item })}
                      />
                    </>
                  )}
                </div>
                <button className="text-btn" onClick={() => show({ mode: 'fill', item })}>
                  填写
                  <ArrowRight size={15} />
                </button>
              </footer>
            </article>
          )
        })}
      </div>
      {panel?.mode === 'fill' && (
        <Fill
          role={skillById(panel.item.role)}
          item={panel.item}
          edit={() => edit(panel.item, !list.includes(panel.item))}
          close={close}
        />
      )}
      {(panel?.mode === 'edit' || panel?.mode === 'import') && (
        <Designer original={panel.item} imported={panel.mode === 'import'} close={close} saved={saved} />
      )}
      {panel?.mode === 'remove' && (
        <Confirm
          title="删除任务模板？"
          action="删除模板"
          close={close}
          danger
          confirm={async () => {
            update((s) => ({ taskForms: s.taskForms.filter((t) => t.id !== panel.item.id) }))
            await saveLocal()
            reset()
          }}
        >
          「{panel.item.title}」及其工作台入口会被移除。已有对话、任务、资料和技能保留。
        </Confirm>
      )}
      {(panel?.mode === 'export' || panel?.mode === 'device') && (
        <Confirm
          title={panel.mode === 'device' ? '发送任务模板？' : '导出任务模板？'}
          action={panel.mode === 'device' ? '选择设备' : '导出模板'}
          close={close}
          confirm={async () => {
            await transfer(panel.item, panel.mode === 'device')
            if (panel.mode === 'export') toast('已导出任务模板。')
          }}
        >
          文件为未加密的
          JSON，包含模板名称、文字、填空、选项、交付要求和技能名称。个人技能需在新设备重新关联。核对内容后再分享。
          <details className="ly-form-preview">
            <summary>查看导出内容</summary>
            <pre>
              {exportPattern(
                panel.item,
                builtin.some((s) => s.id === panel.item.role),
              )}
            </pre>
          </details>
        </Confirm>
      )}
    </div>
  )
}
