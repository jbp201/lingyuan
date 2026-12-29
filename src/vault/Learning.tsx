import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  BookOpen,
  Check,
  GraduationCap,
  LockKeyhole,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react'
import { go, scope, safeError, when, toast } from '../core/app'
import { readData } from '../core/storage'
import { formatBytes } from '../shared/lan'
import { isDesktop, platform } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import { localStamp } from '../core/filename'
import { IconButton, Row, Spinner, Toggle, errorCaption } from '../ui/primitives'
import { sealVault } from './container'
import { Panel, SecretField } from './Panels'
import { collect, list, insert, ledger, type Catalog, type Preferences, type Restored } from './school'
import './learning.css'

type Key = keyof Catalog
const initial: Preferences = { keepNotes: false, keepNames: false, keepEvidence: true }
export default function Learning() {
  const [owner] = useState(scope)
  const [library, load] = useState<Catalog>()
  const [marked, check] = useState<Set<string>>(new Set())
  const [options, pick] = useState(initial)
  const [busy, wait] = useState(false)
  const [progress, current] = useState('')
  const [issue, fail] = useState('')
  const [result, finish] = useState('')
  const [password, enter] = useState(''),
    [again, repeat] = useState('')
  const [version, refresh] = useState(0)
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    let active = true
    void list(owner)
      .then((value) => {
        if (active) load(value)
      })
      .catch((e) => {
        if (active) fail(safeError(e))
      })
    return () => {
      active = false
      live.current = false
    }
  }, [owner, version])
  const selected: Catalog = {
    decks: (library?.decks || []).filter((d) => marked.has(d.id)),
    records: (library?.records || []).filter((r) => marked.has(r.id)),
  }
  const total = selected.decks.length + selected.records.length
  const change = (ids: string[], select: boolean) => {
    const next = new Set(marked)
    for (const id of ids)
      if (select) next.add(id)
      else next.delete(id)
    check(next)
    fail('')
    finish('')
  }
  const toggle = (edit: Partial<Preferences>) => {
    pick({ ...options, ...edit })
    finish('')
  }
  const save = async (send: boolean) => {
    if (!total || busy) return
    wait(true)
    fail('')
    finish('')
    try {
      if (password !== again) throw Error('两次输入的口令不一致。')
      if (password.trim().length < 8) throw Error('请使用至少 8 个字符的独立备份口令。')
      if (selected.records.length > 500 || selected.decks.length > 500)
        throw Error('请分批选择，每种资料每次最多 500 份。')
      current('正在读取本机资料')
      const data = await collect(owner, selected, options, (n) => current('正在整理 ' + n + ' / ' + total))
      current('正在加密')
      const bytes = await sealVault(data, password)
      if (scope() !== owner || !live.current) return
      const name = '灵元学习资料-' + localStamp() + '.lyvault'
      if (send) {
        if (bytes.length > 16 * 1024 * 1024) throw Error('设备接力每份最多 16 MB，请减少选择或保存在本机。')
        const { beginSend } = await import('../ui/Reach')
        if (scope() !== owner || !live.current) return
        beginSend({ file: new File([Uint8Array.from(bytes)], name, { type: 'application/octet-stream' }) })
      } else {
        current('请在系统中选择保存位置')
        const write = isDesktop ? saveNewDesktopFile : platform.saveFile
        await write(name, 'application/octet-stream', bytes)
      }
      enter('')
      repeat('')
      finish(
        (send ? '已交给设备接力，请核对收件设备' : '已保存加密备份') + ' · ' + formatBytes(bytes.length),
      )
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
      current('')
    }
  }
  const optionsFor = (kind: Key) => {
    if (!library) return null
    const rows = library[kind]
    const all = rows.length > 0 && rows.every((t) => marked.has(t.id))
    const title = kind === 'records' ? '文字稿' : '学习卡组'
    const Icon = kind === 'records' ? AudioLines : GraduationCap
    return (
      <section className="lyv-learn-list">
        <header>
          <Icon size={16} />
          <b>
            {title} · {rows.length}
          </b>
          {!!rows.length && (
            <button
              className="text-btn"
              disabled={busy}
              onClick={() =>
                change(
                  rows.map((r) => r.id),
                  !all,
                )
              }
            >
              {all ? '清空' : '全选'}
              {title}
            </button>
          )}
        </header>
        {!!rows.length && (
          <div>
            {rows.map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={marked.has(item.id)}
                  disabled={busy}
                  onChange={(e) => change([item.id], e.target.checked)}
                />
                <span>
                  {item.title}
                  <small>
                    {'ids' in item
                      ? item.ids.length + ' 张' + (item.resume ? ' · 练习中' : '')
                      : item.count + ' 段 · 已核 ' + item.checked}{' '}
                    · {when(item.updated)}
                  </small>
                </span>
              </label>
            ))}
          </div>
        )}
      </section>
    )
  }
  const disabled = !total || busy || !password || !again
  return (
    <>
      <Panel title="学习卡组和访谈文字稿">
        <div className="row spread">
          <p className="footnote">
            单独生成一份学习备份，保留卡片、自评、复习安排和本轮顺序。同步选择对应文字稿，可以恢复卡片的回听位置。
          </p>
          <IconButton
            icon={RefreshCw}
            label="刷新学习资料"
            disabled={busy}
            onClick={() => {
              load(undefined)
              fail('')
              refresh((n) => n + 1)
            }}
          />
        </div>
        {!library && !issue && <Spinner />}
        {library && !library.decks.length && !library.records.length && (
          <div className="row wrap">
            <button className="btn sm" onClick={() => go('study')}>
              <GraduationCap size={15} />
              打开学习卡片
            </button>
            <button className="btn sm" onClick={() => go('listen')}>
              <AudioLines size={15} />
              打开录音整理
            </button>
          </div>
        )}
        <div className="lyv-learning">
          {optionsFor('decks')}
          {optionsFor('records')}
        </div>
        <div className="group-list">
          {!!selected.decks.length && (
            <Row
              title="卡片来源和原句"
              note="含来源名称、引文和同批文字稿关联。其他对话、笔记、作品链接不迁移。"
            >
              <Toggle
                label="带上卡片来源和原句"
                disabled={busy}
                value={options.keepEvidence}
                onChange={(keepEvidence) => toggle({ keepEvidence })}
              />
            </Row>
          )}
          {!!selected.records.length && (
            <>
              <Row title="发言人与负责人" note="关闭后不复制这两个字段。">
                <Toggle
                  label="带上发言人与负责人"
                  disabled={busy}
                  value={options.keepNames}
                  onChange={(keepNames) => toggle({ keepNames })}
                />
              </Row>
              <Row title="文字稿私人备注" note="关闭后不复制备注。">
                <Toggle
                  label="带上私人备注"
                  disabled={busy}
                  value={options.keepNotes}
                  onChange={(keepNotes) => toggle({ keepNotes })}
                />
              </Row>
            </>
          )}
        </div>
        <p className="footnote">
          备份不附录音、媒体名字段和常用词表。标题可能来自文件名，正文、题目、提示、标签和原句内仍可能包含人名或私人信息。请只选可以带走的内容。
        </p>
      </Panel>
      <Panel title="加密学习资料">
        <div className="lyv-school-numbers">
          已选 {selected.decks.length} 个卡组 · {selected.decks.reduce((n, r) => n + r.ids.length, 0)}{' '}
          张卡片 · {selected.records.length} 份文字稿
        </div>
        <div className="lyv-filters">
          <SecretField value={password} set={enter} />
          <SecretField confirm value={again} set={repeat} />
        </div>
        <p className="footnote">
          在目标设备用「导入备份」解密。请使用 3.3.0 或更新版本。文件最多 32 MB，设备接力最多 16
          MB。口令遗失无法找回，请与文件分开保管。
        </p>
        {!!progress && <small role="status">{progress}</small>}
        {errorCaption(issue)}
        {result && (
          <div className="lyv-saved">
            <Check size={15} />
            {result}
          </div>
        )}
        <div className="row wrap">
          <button className="btn primary" disabled={disabled} onClick={() => void save(false)}>
            {busy ? <Spinner /> : <LockKeyhole size={15} />}加密并保存
          </button>
          <button className="btn" disabled={disabled} onClick={() => void save(true)}>
            <Send size={15} />
            发送加密副本
          </button>
        </div>
      </Panel>
    </>
  )
}

export function ImportLearning({ pack, close }: { pack: Restored; close: () => void }) {
  const [owner] = useState(scope)
  const [duplicate, repeat] = useState<boolean>()
  const [issue, fail] = useState('')
  const [busy, wait] = useState(false)
  const [done, finish] = useState(false)
  useEffect(() => {
    let live = true
    void readData(ledger(owner, pack.uid), false)
      .then((v) => {
        if (live) repeat(v)
      })
      .catch((e) => {
        if (live) fail(safeError(e))
      })
    return () => {
      live = false
    }
  }, [owner, pack])
  const accept = async () => {
    if (busy || done || duplicate !== false) return
    wait(true)
    fail('')
    try {
      await insert(owner, pack)
      if (scope() === owner) {
        finish(true)
        toast('学习资料已导入为本机副本。')
      }
    } catch (error) {
      fail(safeError(error))
    } finally {
      wait(false)
    }
  }
  const lines = [
    ...pack.decks.map(
      (d) => '卡组 · ' + d.title + ' · ' + d.cards.length + ' 张' + (d.resume ? ' · 可继续' : ''),
    ),
    ...pack.records.map((t) => '文字稿 · ' + t.title + ' · ' + t.cues.length + ' 段'),
  ]
  return (
    <Panel title="核对学习备份">
      <p className="footnote">
        备份于 {new Date(pack.created).toLocaleString('zh-CN')} · {pack.decks.length} 个卡组 ·{' '}
        {pack.records.length} 份文字稿
      </p>
      <div className="lyv-school-rows">
        {lines.map((v, i) => (
          <p key={i}>{v}</p>
        ))}
      </div>
      <p className="footnote">
        本批可恢复 {pack.linked}{' '}
        处卡片与发言关联。会添加独立副本，保留本机现有资料。恢复后用原音频重新关联即可回听。不会自动发送消息或创建日程。
      </p>
      {duplicate && <p className="lyv-saved">此学习备份已导入，已跳过重复内容。</p>}
      {done && (
        <p className="lyv-saved">
          <ShieldCheck size={16} />
          学习资料已导入，已有内容保留。
        </p>
      )}
      {errorCaption(issue)}
      <div className="row wrap">
        {!done && !duplicate && (
          <button
            className="btn primary"
            disabled={busy || duplicate !== false}
            onClick={() => void accept()}
          >
            {busy ? <Spinner /> : <BookOpen size={15} />}确认导入学习副本
          </button>
        )}
        {(done || duplicate) && !!pack.decks.length && (
          <button className="btn" onClick={() => go('study')}>
            查看学习卡片
          </button>
        )}
        {(done || duplicate) && !!pack.records.length && (
          <button className="btn" onClick={() => go('listen')}>
            查看文字稿
          </button>
        )}
        <button className="btn" onClick={close} disabled={busy}>
          关闭预览
        </button>
      </div>
    </Panel>
  )
}
