import { Archive, Check, FolderOpen, PackageOpen, ShieldCheck } from 'lucide-react'
import type { Selection } from './contracts'
import { type Flow } from './Picker'
import { formatLabel, kinds, labels } from './shared'

const descriptions: Record<Flow, [string, string, string]> = {
  delivery: [
    '按类型打包',
    '按文件夹整理成 ZIP，附带可点击的目录。适合交作业、项目结项与汇报。',
    'PDF 交付原件。研读工作集需单独勾选，默认不附个人观点。',
  ],
  migration: [
    '换设备继续编辑',
    '保留可编辑文件、内嵌图片与批注。将 ZIP 拷到另一台设备后，选择「恢复文件」。',
    '迁移包不加密。请仅用于个人备份。',
  ],
  restore: [
    '恢复到当前空间',
    '读取灵元作品包、普通 ZIP 和校园示例包。选择后先核对，再保存。',
    '遇到同编号作品时会自动新建副本。',
  ],
}
export function Summary({
  flow,
  items,
  reviewing,
  name,
  rename,
}: {
  flow: Flow
  items: Selection[]
  reviewing: boolean
  name: string
  rename: (name: string) => void
}) {
  const [title, detail, foot] = descriptions[flow]
  const Art = flow === 'delivery' ? PackageOpen : flow === 'migration' ? Archive : FolderOpen
  const shown = kinds.filter((kind) => items.some((item) => item.kind === kind))
  return (
    <aside className="lypack-summary">
      <div className="lypack-hero" data-mode={flow}>
        <span className="lypack-badge">
          <Art size={24} strokeWidth={1.7} />
        </span>
        <div>
          <h3>{title}</h3>
          <p>{detail}</p>
        </div>
      </div>
      {reviewing && flow !== 'restore' && (
        <label className="field">
          <span>压缩包文件名</span>
          <span className="lypack-filename">
            <input
              value={name}
              onChange={(e) => rename(e.target.value)}
              maxLength={65}
              placeholder={flow === 'delivery' ? '交付成果' : '设备迁移'}
            />
            <span>.zip</span>
          </span>
        </label>
      )}
      <div className="lypack-summary-body">
        <div className="lypack-list-head">
          <b>本次选择</b>
          <span>{items.length} 项</span>
        </div>
        {shown.length ? (
          shown.map((kind) => (
            <div key={kind} className="lypack-summary-kind">
              <Check size={14} />
              <span>{labels[kind]}</span>
              {flow !== 'restore' && <small>{formatLabel(kind, flow)}</small>}
              <strong>{items.filter((item) => item.kind === kind).length}</strong>
            </div>
          ))
        ) : (
          <p className="lypack-caption">
            勾选需要的作品。这里只处理本次选择，聊天、设置和账号信息不会打包。
          </p>
        )}
        <div className="lypack-local">
          <ShieldCheck size={16} />
          <span>{foot}</span>
        </div>
      </div>
    </aside>
  )
}
