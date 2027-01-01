import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import {
  Archive,
  ArrowRight,
  Check,
  FileLock2,
  Folder,
  KeyRound,
  LockKeyhole,
  MessageSquareText,
  NotebookPen,
  Paperclip,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Upload,
  Workflow,
} from 'lucide-react'
import {
  data,
  go,
  profile,
  safeError,
  saveLocal,
  scope,
  show,
  toast,
  update,
  useData,
  useUI,
} from '../core/app'
import { platform, isDesktop } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import { builtin } from '../core/skills'
import { localStamp } from '../core/filename'
import { Confirm, Field, Page, Row, Spinner, Toggle, errorCaption } from '../ui/primitives'
import { formatBytes } from '../shared/lan'
import {
  defaultChoices,
  makeContents,
  mergeContent,
  readContents,
  selected,
  type Choices,
  type Contents,
} from './contents'
import { openVault, sealVault, vaultLimit } from './container'
import './vault.css'
import { Panel, SecretField } from './Panels'
import type { Restored } from './school'
const Learning = lazy(() => import('./Learning'))
const ImportLearning = lazy(() => import('./Learning').then((m) => ({ default: m.ImportLearning })))

const empty = (x: ReturnType<typeof selected>) =>
  !x.threads.length &&
  !x.notes.length &&
  !x.skills.length &&
  !x.taskForms.length &&
  !x.projects.length &&
  !x.flows.length &&
  !x.preferences &&
  !x.favorites.length
function Summary({ item }: { item: ReturnType<typeof selected> }) {
  return (
    <div className="lyv-summary">
      {[
        [item.threads.length, '对话'],
        [item.projects.length, '项目'],
        [item.notes.length, '笔记'],
        [item.skills.length, '技能'],
        [item.taskForms.length, '任务模板'],
        [item.flows.length, '工作流'],
      ].map(([count, label]) => (
        <span key={label}>
          <strong>{count}</strong>
          <small>{label}</small>
        </span>
      ))}
    </div>
  )
}
function Backup() {
  const value = useData()
  const [choose, pick] = useState<Choices>(defaultChoices)
  const [period, range] = useState(0)
  const [password, enter] = useState(''),
    [again, repeat] = useState('')
  const [busy, work] = useState(false)
  const [error, issue] = useState(''),
    [result, complete] = useState('')
  const bundle = selected(value, choose)
  const count = bundle.threads.reduce(
    (n, t) =>
      n +
      t.entries.reduce((a, m) => a + (m.attachments?.length || 0) + (m.plan?.materials?.length || 0), 0),
    0,
  )
  const patch = (edit: Partial<Choices>) => {
    pick((s) => ({ ...s, ...edit }))
    issue('')
    complete('')
  }
  const save = async (share = false) => {
    const owner = scope()
    work(true)
    issue('')
    complete('')
    try {
      if (password !== again) throw new Error('两次输入的口令不一致。')
      if (empty(bundle)) throw new Error('请至少选择一项有内容的资料。')
      const bytes = await sealVault(makeContents(value, choose), password)
      if (owner !== scope()) return
      const name = '灵元资料-' + localStamp() + '.lyvault'
      const saveAs =
        share && platform.shareFile
          ? platform.shareFile
          : isDesktop
            ? saveNewDesktopFile
            : platform.saveFile
      await saveAs(name, 'application/octet-stream', bytes)
      enter('')
      repeat('')
      complete((share ? '已打开分享面板' : '已保存加密备份') + ' · ' + formatBytes(bytes.length))
    } catch (e) {
      issue(safeError(e))
    } finally {
      work(false)
    }
  }
  return (
    <>
      <Panel title="选择要带走的资料">
        <div className="lyv-filters">
          <Field label="对话和笔记范围">
            <select
              value={choose.project || ''}
              onChange={(e) => patch({ project: e.target.value || undefined })}
            >
              <option value="">所有项目与独立资料</option>
              {value.projects.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="最后更新">
            <select
              value={period}
              onChange={(e) => {
                const days = Number(e.target.value)
                range(days)
                patch({ after: days ? Date.now() - days * 86400000 : undefined })
              }}
            >
              <option value={0}>所有时间</option>
              {[7, 30, 90, 365].map((n) => (
                <option key={n} value={n}>
                  最近 {n} 天
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="group-list">
          <Row
            icon={MessageSquareText}
            title="本机对话"
            note="含仅本机对话和归档，只保存正文，不带执行权限或思考过程。"
          >
            <Toggle value={choose.chats} onChange={(chats) => patch({ chats })} label="备份对话" />
          </Row>
          {choose.chats && count > 0 && (
            <Row
              icon={Paperclip}
              title={'对话附件 · ' + count}
              note="包含图片、附件文字和计划资料副本，请核对私人信息。"
            >
              <Toggle
                value={choose.attachments}
                onChange={(attachments) => patch({ attachments })}
                label="备份对话附件"
              />
            </Row>
          )}
          <Row
            icon={NotebookPen}
            title="项目与资料笔记"
            note="备份笔记正文和标签。项目目标随对话或笔记保存。"
          >
            <Toggle value={choose.notes} onChange={(notes) => patch({ notes })} label="备份资料笔记" />
          </Row>
          <Row
            icon={Sparkles}
            title="个人技能、收藏与任务模板"
            note="包含模板内的固定文字和选项。安装的市场技能在新设备上按个人技能导入。"
          >
            <Toggle value={choose.roles} onChange={(roles) => patch({ roles })} label="备份技能与收藏" />
          </Row>
          <Row
            icon={Workflow}
            title="个人工作流"
            note="保留步骤和要求。迁移后需重新选择模型，不包括运行记录。"
          >
            <Toggle value={choose.flows} onChange={(flows) => patch({ flows })} label="备份工作流" />
          </Row>
          <Row icon={Settings2} title="工作偏好与记忆" note="导入为一份私人笔记，由你决定是否启用。">
            <Toggle
              value={choose.preferences}
              onChange={(preferences) => patch({ preferences })}
              label="备份工作偏好"
            />
          </Row>
        </div>
        {choose.flows && !choose.roles && bundle.flows.length > 0 && (
          <p className="footnote">使用个人技能的步骤需要在导入后重新关联。</p>
        )}
      </Panel>
      <Panel title="为副本设置口令">
        <Summary item={bundle} />
        <div className="lyv-filters">
          <SecretField value={password} set={enter} />
          <SecretField confirm value={again} set={repeat} />
        </div>
        <p className="footnote">
          口令只用于本次加密，灵元无法找回。请单独保管，勿与文件一起发送。单份备份最多 32 MB。
        </p>
        {errorCaption(error)}
        {result && (
          <div className="lyv-saved">
            <Check size={15} />
            {result}
          </div>
        )}
        <div className="row wrap">
          <button
            className="btn primary"
            disabled={!password || !again || busy || empty(bundle)}
            onClick={() => void save()}
          >
            {busy ? <Spinner /> : <LockKeyhole size={15} />}加密并保存
          </button>
          {platform.shareFile && (
            <button
              className="btn"
              disabled={!password || !again || busy || empty(bundle)}
              onClick={() => void save(true)}
            >
              <Share2 size={15} />
              加密后分享
            </button>
          )}
        </div>
      </Panel>
    </>
  )
}

function ImportBackup({ first }: { first?: File }) {
  const [file, choose] = useState(first)
  const [password, edit] = useState('')
  const [pack, preview] = useState<Contents>()
  const [learning, school] = useState<Restored>()
  const [busy, work] = useState(false)
  const [error, issue] = useState('')
  const [result, complete] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const prior = useData((s) => s.imports)
  const [pending, retry] = useState(false)
  const select = (f?: File) => {
    retry(false)
    choose(f)
    edit('')
    issue('')
    complete(false)
    preview(undefined)
    school(undefined)
    if (f && f.size > vaultLimit) issue('这个文件超过 32 MB，请在原设备分开备份。')
  }
  const decrypt = async () => {
    if (!file) return
    const owner = scope()
    work(true)
    issue('')
    try {
      const raw = await openVault(file, password)
      const { isSchool, decode } = await import('./school')
      if (scope() === owner) {
        if (isSchool(raw)) school(decode(raw))
        else preview(readContents(raw))
        edit('')
      }
    } catch (e) {
      issue(safeError(e))
    } finally {
      work(false)
    }
  }
  const restore = async () => {
    if (!pack) return
    const owner = scope()
    work(true)
    issue('')
    try {
      if (!pending) {
        const next = mergeContent(data(), pack, builtin, {
          ...defaultChoices(),
          attachments: true,
          preferences: true,
        })
        update(next)
        retry(true)
      }
      await saveLocal()
      if (owner !== scope()) return
      retry(false)
      complete(true)
      preview(undefined)
      choose(undefined)
      toast('资料已作为本机副本导入。')
    } catch (e) {
      issue(safeError(e))
    } finally {
      work(false)
    }
  }
  if (learning)
    return (
      <Suspense fallback={<Spinner />}>
        <ImportLearning pack={learning} close={() => select()} />
      </Suspense>
    )
  const summary = pack && [
    ...pack.threads.map((t) => '对话 · ' + t.title),
    ...pack.notes.map((n) => '笔记 · ' + n.title),
    ...pack.projects.map((n) => '项目 · ' + n.title),
    ...pack.flows.map((f) => '工作流 · ' + f.title),
    ...pack.taskForms.map((f) => '任务模板 · ' + f.title),
  ]
  const duplicate = !pending && !!pack && prior.includes(pack.uid)
  return (
    <>
      <Panel title="打开灵元备份">
        <input
          type="file"
          ref={input}
          hidden
          accept=".lyvault,application/octet-stream"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) select(f)
            e.target.value = ''
          }}
        />
        <button className="lyv-open" type="button" disabled={busy} onClick={() => input.current?.click()}>
          <FileLock2 size={24} />
          <span>
            {file ? file.name : '选择 .lyvault 文件'}
            <small>{file ? formatBytes(file.size) : '文件仅在本机解密'}</small>
          </span>
          <Upload size={17} />
        </button>
        {file && !pack && !learning && (
          <>
            <SecretField value={password} set={edit} />
            <div className="row">
              <button
                className="btn primary"
                disabled={busy || !password || file.size > vaultLimit}
                onClick={() => void decrypt()}
              >
                {busy ? <Spinner /> : <KeyRound size={15} />}解密并预览
              </button>
            </div>
          </>
        )}
        {!pack && errorCaption(error)}
        {result && (
          <div className="lyv-saved">
            <ShieldCheck size={16} />
            导入完成，原来的内容已保留。
          </div>
        )}
        {result && (
          <div className="row wrap">
            <button className="btn" onClick={() => go('tasks')}>
              查看对话
              <ArrowRight size={15} />
            </button>
            <button className="btn" onClick={() => go('library')}>
              打开笔记
              <ArrowRight size={15} />
            </button>
          </div>
        )}
      </Panel>
      {pack && (
        <Panel title={'备份于 ' + new Date(pack.created).toLocaleString('zh-CN')}>
          <Summary item={pack} />
          {summary && summary.length > 0 && (
            <details className="lyv-inspect">
              <summary>核对内容 · {summary.length} 项</summary>
              <ul>
                {summary.slice(0, 200).map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
              {summary.length > 200 && <small>已列出前 200 项。</small>}
            </details>
          )}
          {pack.skills.map((s, i) => (
            <details key={i} className="lyv-inspect">
              <summary>个人技能 · {s.name}</summary>
              <p>{s.system}</p>
            </details>
          ))}
          {pack.preferences && <p className="footnote">附带的工作偏好将新建一条笔记，不会替换你的设置。</p>}
          <p className="footnote">
            仅导入你信任的备份。导入会新增副本，所有对话默认仅本机可见。技能与工作流不会自动运行。日程、文件授权和登录信息需要另行设置。
          </p>
          {duplicate && <p className="lyv-saved">此备份已导入，已跳过重复内容。</p>}
          {pending && !busy && (
            <p role="alert" className="alert-panel">
              资料已在内存中合并，但写入失败。请勿退出灵元，可释放空间后重试保存。
            </p>
          )}
          {errorCaption(error)}
          <div className="row wrap">
            <button
              className="btn primary"
              onClick={() => void restore()}
              disabled={busy || duplicate || empty(pack)}
            >
              {busy && <Spinner />}
              {pending ? '重试保存' : '确认导入副本'}
            </button>
            <button className="btn" disabled={busy} onClick={() => select()}>
              关闭预览
            </button>
          </div>
        </Panel>
      )}
    </>
  )
}

function LegacyCopy() {
  const [summary, display] = useState<{ threads: number; notes: number }>()
  const [confirm, ask] = useState(false)
  const [error, issue] = useState('')
  useEffect(() => {
    const owner = profile()
    void saveLocal()
      .then(() => owner.legacySummary())
      .then((summary) => {
        if (profile() === owner) display(summary)
      })
      .catch((e) => issue(safeError(e)))
  }, [])
  if (!summary) return errorCaption(error)
  return (
    <div className="group-list">
      <Row
        icon={Archive}
        title="旧版本加密副本"
        note={
          '升级前保留了 ' +
          summary.threads +
          ' 条对话和 ' +
          summary.notes +
          ' 份笔记。新版本的修改不会回写旧副本。'
        }
        onClick={() => ask(true)}
      />
      {confirm && (
        <Confirm
          title="清理升级前的本机副本？"
          action="清理旧副本"
          danger
          close={() => ask(false)}
          confirm={async () => {
            const owner = profile()
            await saveLocal()
            await owner.discardLegacy()
            display(undefined)
            toast('已清理旧版本副本。')
          }}
        >
          请先确认新版中已经能打开旧资料。清理只移除本机当前账号的旧格式存档，完成后无法用旧版本读取这份存档。
        </Confirm>
      )}
    </div>
  )
}
export default function Vault() {
  const first = useUI((s) => s.vaultFile)
  const [tab, change] = useState<'backup' | 'restore' | 'school'>(first ? 'restore' : 'backup')
  return (
    <Page title="资料加密备份" extra="lyv-page" caption="用一份带口令的本地副本，把资料带到另一台设备。">
      <div className="switch-tabs">
        <button
          data-active={tab === 'backup'}
          onClick={() => {
            show({ vaultFile: undefined })
            change('backup')
          }}
        >
          创建备份
        </button>
        <button
          data-active={tab === 'school'}
          onClick={() => {
            show({ vaultFile: undefined })
            change('school')
          }}
        >
          学习资料
        </button>
        <button data-active={tab === 'restore'} onClick={() => change('restore')}>
          导入备份
        </button>
      </div>
      {!first && tab !== 'school' && (
        <div className="group-list">
          <Row
            icon={MessageSquareText}
            title="导入旧对话"
            note="从 DeepSeek 或 ChatGPT 导出的文件中选择"
            onClick={() => go('chatImport')}
          />
        </div>
      )}
      {tab === 'backup' ? (
        <Backup />
      ) : tab === 'school' ? (
        <Suspense fallback={<Spinner />}>
          <Learning />
        </Suspense>
      ) : (
        <ImportBackup first={first} />
      )}
      <section className="lyv-help">
        <ShieldCheck size={18} />
        <div>
          <strong>备份范围</strong>
          <p>
            不收集登录信息、模型密钥、账单、设备权限、待审批操作或远端对话副本。你手动输入的敏感内容、图片和笔记仍可能包含私人信息，请核对后再分享。
          </p>
          <p>办公作品和白板可在成果打包中导出。代码项目使用项目内的 ZIP 导出，日程可导出为日历文件。</p>
          <button className="text-btn" onClick={() => go('transfer')}>
            <Folder size={14} />
            前往成果打包
          </button>
        </div>
      </section>
      <LegacyCopy />
    </Page>
  )
}
