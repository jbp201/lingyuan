import { CheckCircle2, CircleAlert, FileSearch, Link2, ShieldCheck, X } from 'lucide-react'
import type { Project } from '../core/types'
import { deliverTitle } from './delivery'
import type { Archive, Incoming, Reviewed, Review } from './contracts'
import { Icon } from './Picker'
import { formatLabel, sizeText } from './shared'

interface Props {
  review: Review
  anonymous: boolean
  audit: (value: boolean) => void
  reduce: boolean
  protect: (value: boolean) => void
  remove: (key: string) => void
  include: (ids: string[]) => void
  available: Set<string>
  open?: (item: Reviewed) => void
}
function FlagList({ row, reduce }: { row: Reviewed; reduce: boolean }) {
  return (
    <ul className="lypack-flags">
      {row.flags.map((flag, i) => {
        const handled = reduce && flag.removable
        return (
          <li key={i} data-handled={!!handled}>
            {handled ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
            <span>
              {flag.text}
              {handled ? '交付副本已设置省略。' : ''}
            </span>
          </li>
        )
      })}
      {!row.flags.length && <li>未发现常见字段线索，仍需检查正文和图片。</li>}
    </ul>
  )
}
export function OutgoingReview({
  review,
  anonymous,
  audit,
  reduce,
  protect,
  remove,
  include,
  available,
  open,
}: Props) {
  const { items, mode } = review
  const selected = new Set(items.filter((r) => r.kind === 'pdf').map((r) => r.originId))
  const missing = [...new Set(items.flatMap((r) => r.linked.filter((id) => !selected.has(id))))]
  const canAdd = missing.filter((id) => available.has(id))
  return (
    <div className="form-stack">
      {mode === 'delivery' ? (
        <section className="lypack-checkup">
          <label className="lypack-toggle">
            <span className="tone row-icon">
              <FileSearch size={18} />
            </span>
            <span className="flex-1">
              <strong>匿名交付检查</strong>
              <small>检查姓名线索、作者、封面、批注和讲者备注。</small>
            </span>
            <input type="checkbox" checked={anonymous} onChange={(e) => audit(e.target.checked)} />
          </label>
          {anonymous && (
            <>
              <label className="lypack-toggle">
                <input type="checkbox" checked={reduce} onChange={(e) => protect(e.target.checked)} />
                <span>
                  <strong>在副本中隐藏已知身份字段</strong>
                  <small>
                    改用编号文件名，省略 Word 作者与自动封面、演示备注、题录私注和标签。原件保持不变。
                  </small>
                </span>
              </label>
              <p className="lypack-note">
                请人工复核正文、图像、工作表、文件名和 PDF
                原件。此检查无法识别所有人名或保证匿名，参考文献的作者著录会保留。
              </p>
            </>
          )}
        </section>
      ) : (
        <>
          <div className="lypack-banner">
            <ShieldCheck size={18} />
            <p>迁移包包含可编辑原稿、内嵌插图、批注和笔记，ZIP 文件不加密。请保存在可信设备上。</p>
          </div>
          {missing.length > 0 && (
            <div className="lypack-note">
              <p>
                有 {missing.length} 份关联 PDF 未选中或已移除。迁移副本会忽略这些阅读链接，题录正文保留。
              </p>
              {!!canAdd.length && (
                <button className="text-btn" onClick={() => include(canAdd)}>
                  <Link2 size={14} />
                  补选 {canAdd.length} 份 PDF 并复核
                </button>
              )}
            </div>
          )}
        </>
      )}
      <div className="lypack-list-head">
        <b>核对文件</b>
        <span>预估 {sizeText(review.estimated)}</span>
      </div>
      <div className="lypack-rows">
        {items.map((row, i) => (
          <div className="lypack-review-row" key={row.key}>
            <div className="row">
              <Icon kind={row.kind} />
              <span className="row-data">
                <strong title={row.title}>{row.title}</strong>
                <small>
                  {formatLabel(row.kind, mode)}
                  {reduce ? ' · ' + deliverTitle(row, i, true) : ''}
                  {mode === 'migration' && !!row.linked.length
                    ? ' · 关联 ' + row.linked.length + ' 份 PDF'
                    : ''}
                </small>
              </span>
              <span className="lypack-kind">{sizeText(row.estimate)}</span>
              <button
                className="icon-btn"
                onClick={() => remove(row.key)}
                title="从本次选择移除"
                aria-label={'移除 ' + row.title}
              >
                <X size={16} />
              </button>
            </div>
            {row.problem ? (
              <div className="alert-panel">{row.problem}</div>
            ) : (
              anonymous && (
                <>
                  <FlagList row={row} reduce={reduce} />
                  {open && (
                    <button className="text-btn lypack-original" onClick={() => open(row)}>
                      复核原件
                    </button>
                  )}
                </>
              )
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

interface IncomingProps {
  archive: Archive
  items: Incoming[]
  projects?: readonly Project[]
  project?: string
  assign: (id: string | undefined) => void
}

export function IncomingReview({ archive, items, projects, project, assign }: IncomingProps) {
  const restoreEditable = archive.mode === 'migration' || archive.mode === 'single'
  return (
    <div className="form-stack">
      <div className="lypack-banner">
        <ShieldCheck size={19} />
        <p>恢复到当前工作空间。已有作品会保留，编号冲突时新建副本，笔记和白板始终创建独立副本。</p>
      </div>
      {restoreEditable ? (
        <p className="lypack-caption">只重连本次一同恢复的 PDF，未选择的原件不会接到其他同名文件。</p>
      ) : (
        <p className="lypack-note">
          将按通用文件可读取的内容新建办公作品。复杂版式、宏、演示动画等可能无法还原。白板按文字大纲重建。同一题录的不同导出文件可只勾选一份。
        </p>
      )}
      {items.some((i) => i.kind === 'note') && (
        <label className="field">
          <span>恢复的笔记关联到</span>
          <select
            value={project === undefined ? 'keep' : project ? 'id:' + project : 'none'}
            onChange={(e) =>
              assign(
                e.target.value === 'keep'
                  ? undefined
                  : e.target.value === 'none'
                    ? ''
                    : e.target.value.slice(3),
              )
            }
          >
            <option value="keep">保留本机已有的项目关联</option>
            <option value="none">不关联项目</option>
            {projects?.map((p) => (
              <option value={'id:' + p.id} key={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="lypack-list-head">
        <b>将恢复 {items.length} 项</b>
        <span>{sizeText(items.reduce((n, i) => n + i.bytes, 0))}</span>
      </div>
      <div className="lypack-rows">
        {items.map((row) => (
          <div className="lypack-review-row" key={row.key}>
            <div className="row">
              <Icon kind={row.kind} />
              <div className="row-data">
                <strong title={row.title}>{row.title}</strong>
                <small>{row.file.path}</small>
              </div>
              <span className="lypack-kind">{sizeText(row.bytes)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
