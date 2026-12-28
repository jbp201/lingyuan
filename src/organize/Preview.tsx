import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderUp,
  Package,
  Plus,
  Search,
  Upload,
} from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import type { OutputRow, Preview as Result } from './contracts'
import type { OrganizeDesk } from './session'
import { notes } from './output'
import { sizeLabel, statuses } from './plan'

type Add = { files: () => void; folder?: () => void }
type Props = Add & { desk: OrganizeDesk; preview: Result; open: (row: OutputRow) => void }
function Empty({ files, folder }: Add) {
  return (
    <div className="lyo-empty">
      <div aria-hidden className="lyo-art">
        <span>
          <FileImage size={24} />
        </span>
        <span>
          <FileSpreadsheet size={24} />
        </span>
        <span>
          <FileText size={29} />
        </span>
      </div>
      <h2>{folder ? '拖入文件或文件夹' : '选择要整理的附件'}</h2>
      <p>选择论文、票据或办公附件，预览归档目录与新名称，再导出副本。原件保持不变。</p>
      <div className="row wrap">
        <button className="btn primary" onClick={files}>
          <Upload size={16} />
          选择文件
        </button>
        {folder && (
          <button className="btn" onClick={folder}>
            <FolderUp size={16} />
            选择目录
          </button>
        )}
      </div>
      <small>仅在本机处理。文件离开整理区后不会保存在应用资料库中。</small>
    </div>
  )
}
type Tab = 'all' | 'picked' | 'duplicates' | 'conflicts' | 'excluded'
function condition(id: Tab, row: OutputRow) {
  switch (id) {
    case 'all':
      return true
    case 'picked':
      return row.state === 'included'
    case 'duplicates':
      return !!row.source.group
    case 'conflicts':
      return !!row.conflict
    case 'excluded':
      return row.state !== 'included'
  }
}
function resultLabel(row: OutputRow) {
  if (row.state === 'invalid') return '不可用'
  if (row.state === 'duplicate') return '重复跳过'
  if (row.state !== 'included') return statuses[row.state]
  if (!row.part) return '仅清单'
  if (row.conflict) return '同名改号'
  if (row.source.check === 'skipped') return '未核对'
  if (row.source.group) return row.duplicate === row.source.id ? '保留此份' : '相同副本'
  if (row.adjusted) return '名称修正'
  return '纳入'
}
const iconFor = (value: string) =>
  value === '图片'
    ? FileImage
    : value === '表格数据'
      ? FileSpreadsheet
      : value === '压缩文件'
        ? Package
        : value === '其他文件'
          ? File
          : FileText

export function Preview({ desk, preview, open, files, folder }: Props) {
  const { setup } = desk.get()
  const [tab, select] = useState<Tab>('all')
  const [query, search] = useState('')
  const [number, jump] = useState(0)
  const [directory, filter] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const all = useRef<HTMLInputElement>(null)
  const groups = useMemo(
    () => [...new Set(preview.items.map((item) => item.folder).filter(Boolean))].sort(),
    [preview],
  )
  const selectedDirectory = groups.includes(directory) ? directory : ''
  const key = query.trim().toLocaleLowerCase()
  const rows = useMemo(
    () =>
      preview.items.filter(
        (row) =>
          condition(tab, row) &&
          (!selectedDirectory || row.folder === selectedDirectory) &&
          (!key || (row.source.path + ' ' + row.path).toLocaleLowerCase().includes(key)),
      ),
    [tab, key, selectedDirectory, preview],
  )
  const eligible = rows.filter((item) => item.state !== 'invalid')
  const picked = eligible.filter((item) => !setup.excluded.has(item.source.id)).length
  const size = 60
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const index = Math.min(number, pages - 1)
  useEffect(() => {
    if (top.current) top.current.scrollTop = 0
  }, [key, tab, index, selectedDirectory])
  useEffect(() => {
    if (all.current) all.current.indeterminate = picked > 0 && picked < eligible.length
  }, [eligible.length, picked])
  const tabs = [
    ['all', '全部', preview.items.length],
    ['picked', '纳入', preview.selected.length],
    ['duplicates', '相同内容', preview.items.filter((row) => row.count).length],
    ['conflicts', '同名', preview.conflictCount],
    ['excluded', '排除', preview.skipped],
  ] as const
  if (!setup.files.length) return <Empty files={files} folder={folder} />
  if (preview.problem)
    return (
      <div className="lyo-empty">
        <FileText size={26} />
        <strong>请补全整理规则</strong>
        <p>{preview.problem}</p>
      </div>
    )
  return (
    <section className="lyo-preview">
      <div className="lyo-summary">
        <div>
          <strong>{preview.selected.length.toLocaleString()}</strong>
          <span> / {preview.items.length.toLocaleString()} 份纳入整理</span>
        </div>
        <div>
          <strong>{sizeLabel(preview.bytes)}</strong>
          <span> 合计</span>
        </div>
        {preview.saved > 0 && <div className="success">去重节省 {sizeLabel(preview.saved)}</div>}
        {!!setup.edits.size && (
          <button className="text-btn" onClick={() => desk.configure({ edits: new Map() })}>
            清除 {setup.edits.size} 项手动命名
          </button>
        )}
      </div>
      <div className="lyo-search">
        <div className="search-box">
          <Search size={14} />
          <input
            placeholder="搜索原名或输出路径"
            aria-label="查找文件"
            type="search"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              jump(0)
            }}
          />
        </div>
        {groups.length > 0 && (
          <select
            aria-label="按输出目录筛选"
            value={selectedDirectory}
            onChange={(e) => {
              filter(e.target.value)
              jump(0)
            }}
          >
            <option value="">全部目录</option>
            {groups.map((key) => (
              <option key={key}>{key}</option>
            ))}
          </select>
        )}
        <button className="btn sm" onClick={files}>
          <Plus size={14} />
          追加文件
        </button>
        {folder && <IconButton icon={FolderOpen} label="追加目录" onClick={folder} />}
      </div>
      <nav className="lyo-filter">
        {tabs.map(([id, name, count]) => (
          <button
            key={id}
            aria-pressed={id === tab}
            onClick={() => {
              select(id)
              jump(0)
            }}
          >
            {name}
            <small>{count}</small>
          </button>
        ))}
      </nav>
      {(!!preview.indexOnly || !!preview.unchecked) && (
        <p className="lyo-alert">
          {preview.indexOnly > 0 && <span>{preview.indexOnly} 份超过单包上限，仅列清单。</span>}
          {preview.unchecked > 0 && <span>{preview.unchecked} 份超过核对预算，已作为独立文件处理。</span>}
        </p>
      )}
      <div className="lyo-line lyo-legend">
        <input
          ref={all}
          aria-label="勾选当前筛选范围"
          type="checkbox"
          disabled={!eligible.length}
          checked={!!eligible.length && picked === eligible.length}
          onChange={(e) =>
            desk.switchFiles(
              eligible.map((item) => item.source.id),
              e.target.checked,
            )
          }
        />
        <div>
          <span>原文件</span>
          <i />
          <span>整理后路径</span>
          <small>处理方式</small>
        </div>
      </div>
      <div className="lyo-rows" ref={top}>
        {rows.slice(index * size, (index + 1) * size).map((item) => {
          const source = item.source
          const excluded = setup.excluded.has(source.id)
          const Icon = iconFor(source.type)
          const detail = notes(item)
          return (
            <div
              className="lyo-line"
              data-organize-row={item.state}
              key={source.id}
              data-excluded={excluded}
            >
              <input
                type="checkbox"
                aria-label={'选择 ' + source.path}
                disabled={item.state === 'invalid'}
                checked={!excluded && item.state !== 'invalid'}
                onChange={(e) => desk.switchFiles([source.id], e.target.checked)}
              />
              <button onClick={() => open(item)} title={source.path + '\n' + item.path + '\n' + detail}>
                <div className="lyo-origin">
                  <Icon size={17} data-type={source.type} />
                  <div>
                    <strong>{source.name}</strong>
                    <small>
                      {sizeLabel(source.size)}
                      {source.directory ? ' · ' + source.directory : ''}
                    </small>
                  </div>
                </div>
                <ArrowRight size={14} />
                <div className="lyo-target">
                  <strong>{item.path || item.detail || '未指定'}</strong>
                  <small>
                    {item.state === 'duplicate'
                      ? item.detail
                      : item.state === 'invalid'
                        ? '点开查看原因'
                        : [
                            item.date || '日期未知',
                            setup.edits.has(source.id) ? '手动命名' : '',
                            item.part && preview.archive.length > 1 ? '分包 ' + item.part : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                  </small>
                </div>
                <span data-status={item.state} data-warning={!item.part || item.conflict || item.adjusted}>
                  {resultLabel(item)}
                </span>
              </button>
            </div>
          )
        })}
        {!rows.length && <p className="lyo-nothing">当前筛选下没有文件。</p>}
      </div>
      <footer>
        <small>勾选项参与整理，实际导出以“纳入”为准。点击文件可单独调整。</small>
        {pages > 1 && (
          <div className="lyo-pager">
            <IconButton
              label="上一页"
              icon={ChevronLeft}
              size={14}
              disabled={!index}
              onClick={() => jump(index - 1)}
            />
            <span>
              {index + 1}/{pages}
            </span>
            <IconButton
              label="下一页"
              icon={ChevronRight}
              size={14}
              disabled={index + 1 >= pages}
              onClick={() => jump(index + 1)}
            />
          </div>
        )}
      </footer>
    </section>
  )
}

export function Details({
  row,
  preview,
  desk,
  close,
}: {
  row: OutputRow
  preview: Result
  desk: OrganizeDesk
  close: () => void
}) {
  const { source } = row
  const { setup } = desk.get()
  const edit = setup.edits.get(source.id)
  const [stem, rename] = useState(edit?.stem ?? '')
  const [folder, move] = useState(edit?.folder ?? '')
  const [flat, root] = useState(edit?.folder === '')
  const [preferred, keep] = useState(row.duplicate === source.id)
  const same = source.group ? preview.items.filter((item) => item.source.group === source.group) : []
  const invalid = row.state === 'invalid'
  function apply() {
    const override = { stem: stem.trim() || undefined, folder: flat ? '' : folder.trim() || undefined }
    desk.customize(
      source.id,
      override.stem || override.folder !== undefined ? override : undefined,
      preferred ? source.group : undefined,
    )
    close()
  }
  return (
    <Modal
      title="文件详情"
      hint={source.path}
      extra="lyo-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            {invalid ? '关闭' : '取消'}
          </button>
          {!invalid && (
            <button className="btn primary" onClick={apply}>
              <Check size={15} />
              更新预览
            </button>
          )}
        </>
      }
    >
      <div className="form-stack">
        <div className="lyo-file-detail">
          <strong>
            {resultLabel(row)} · {sizeLabel(source.size)}
          </strong>
          {row.path && <span>{row.path}</span>}
          <span>
            {row.date
              ? (row.via === 'name' ? '文件名日期' : '文件修改日期') + ' · ' + row.date
              : '日期未知'}
          </span>
          {notes(row) && <span>{notes(row)}</span>}
        </div>
        {!invalid && (
          <>
            <label className="field">
              <span>指定文件名 · 不含扩展名</span>
              <input
                value={stem}
                onChange={(e) => rename(e.target.value)}
                maxLength={180}
                placeholder="留空时使用批量规则"
              />
              <small>
                {source.extension ? '保留 ' + source.extension : '原件无扩展名'}
                ，特殊字符和过长名称会自动修正。
              </small>
            </label>
            <label className="field">
              <span>指定单层目录</span>
              <input
                disabled={flat}
                value={folder}
                onChange={(e) => move(e.target.value)}
                maxLength={90}
                placeholder="留空时使用批量规则"
              />
            </label>
            <label className="lyo-check">
              <input type="checkbox" checked={flat} onChange={(e) => root(e.target.checked)} />
              直接放在压缩包根目录
            </label>
          </>
        )}
        {same.length > 1 && (
          <div className="lyo-same">
            <strong>相同内容 · {same.length} 份</strong>
            {same.slice(0, 18).map((item) => (
              <span key={item.source.id}>
                {item.duplicate === item.source.id ? '优先 · ' : ''}
                {item.source.path}
              </span>
            ))}
            {same.length > 18 && <span>另有 {same.length - 18} 份</span>}
            {setup.rule.duplicates === 'one' && (
              <label className="lyo-check">
                <input
                  type="checkbox"
                  checked={preferred}
                  disabled={row.duplicate === source.id}
                  onChange={(e) => keep(e.target.checked)}
                />
                改为保留此份
              </label>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
