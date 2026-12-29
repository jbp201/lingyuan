import { useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Check, FilePlus, FolderOpen, Plus, Trash2 } from 'lucide-react'
import { Button, Dialog } from '../shared'
import { useRoom } from './context'
import { newStudy, newTopic, removeTopic, type Topic } from './model'
import { useTask } from './useTask'

export function Worksets() {
  const { store, study, sets, show } = useRoom()
  const [name, rename] = useState(study.title)
  const [title, titleOf] = useState('')
  const [removing, ask] = useState<string>()
  const { error, run, busy } = useTask()
  const target = sets.find((s) => s.id === removing)
  const close = () => {
    if (!busy) show()
  }
  return (
    <Dialog
      title="研读工作集"
      onClose={close}
      footer={
        <>
          {error && (
            <p className="lyrd-issue" role="alert">
              {error}
            </p>
          )}
          {target ? (
            <>
              <Button disabled={busy} onClick={() => ask(undefined)}>
                取消
              </Button>
              <Button
                tone="danger"
                disabled={busy}
                onClick={() =>
                  void run('删除中', async () => {
                    await store.remove(target.id)
                    ask(undefined)
                    show()
                  })
                }
              >
                确认删除
              </Button>
            </>
          ) : (
            <Button disabled={busy} onClick={close}>
              完成
            </Button>
          )}
        </>
      }
    >
      <div className="lyrd-form lyx-stack" inert={busy}>
        {target ? (
          <p>
            将删除「{target.title}」的工作集和 {target.clips} 条笔记，无法撤销。科研办公里的 PDF
            原件、题录和独立副本不会删除。
          </p>
        ) : (
          <>
            <label className="lyx-field">
              当前工作集
              <span className="lyx-inline">
                <input
                  className="lyx-flex"
                  aria-label="当前工作集名称"
                  value={name}
                  maxLength={90}
                  onChange={(e) => rename(e.target.value)}
                />
                <Button
                  tone="outline"
                  disabled={!name.trim() || (name.trim() === study.title && !!sets.length)}
                  onClick={() => {
                    store.update((s) => ({ ...s, title: name.trim() }))
                    show()
                  }}
                >
                  保存名称
                </Button>
              </span>
            </label>
            <label className="lyx-field">
              新建工作集
              <span className="lyx-inline">
                <input
                  className="lyx-flex"
                  aria-label="新工作集名称"
                  maxLength={90}
                  placeholder="例如 论文第二章"
                  value={title}
                  onChange={(e) => titleOf(e.target.value)}
                />
                <Button
                  tone="primary"
                  disabled={!title.trim()}
                  icon={Plus}
                  onClick={() => {
                    store.update(() => newStudy(title.trim()))
                    show()
                  }}
                >
                  新建
                </Button>
              </span>
            </label>
            <div className="lyrd-list">
              {sets.map((row) => (
                <div key={row.id} className="lyx-line">
                  <button
                    className="lyrd-open-set"
                    onClick={() =>
                      void run('打开中', async () => {
                        await store.choose(row.id)
                        show()
                      })
                    }
                  >
                    {row.id === study.id ? <Check size={18} /> : <FolderOpen size={18} />}
                    <span>
                      <strong>{row.title}</strong>
                      <small>
                        {row.files} 份 PDF · {row.clips} 条笔记 ·{' '}
                        {new Date(row.updated).toLocaleDateString()}
                      </small>
                    </span>
                  </button>
                  <Button label={`删除工作集 ${row.title}`} icon={Trash2} onClick={() => ask(row.id)} />
                </div>
              ))}
            </div>
            <p className="lyx-muted">
              工作集与点选的原句、个人观点按当前账号加密保存在本机。请另行备份 PDF 和需要保留的文稿。
            </p>
          </>
        )}
      </div>
    </Dialog>
  )
}

export function Topics({ topic }: { topic?: string }) {
  const { study, store, show } = useRoom()
  const target = study.topics.find((t) => t.id === topic)
  const [item, edit] = useState<Topic>(() => target ?? newTopic(''))
  const [index, place] = useState(() => (target ? study.topics.indexOf(target) : study.topics.length))
  const [removing, ask] = useState(false)
  const [discard, confirm] = useState(false)
  const name = item.title.trim()
  const duplicate = study.topics.some((t) => t.title === name && t.id !== item.id)
  function close() {
    if (removing) return ask(false)
    if (discard) return confirm(false)
    if (
      item.title !== (target?.title ?? '') ||
      item.thought !== (target?.thought ?? '') ||
      (target && study.topics.indexOf(target) !== index)
    )
      return confirm(true)
    show()
  }
  function save() {
    if (!name || duplicate) return
    const entry = { ...item, title: name }
    store.update((s) => {
      const topics = s.topics.filter((t) => t.id !== entry.id)
      topics.splice(index, 0, entry)
      return { ...s, topic: entry.id, topics }
    })
    show()
  }
  function move(step: -1 | 1) {
    place(index + step)
  }
  return (
    <Dialog
      title={target ? '整理主题' : '新建主题'}
      onClose={close}
      footer={
        <>
          {discard ? (
            <>
              <p className="lyrd-issue">尚未保存主题修改。</p>
              <Button onClick={() => confirm(false)}>继续编辑</Button>
              <Button tone="danger" onClick={() => show()}>
                放弃修改
              </Button>
            </>
          ) : removing ? (
            <>
              <Button onClick={() => ask(false)}>保留主题</Button>
              <Button
                tone="danger"
                onClick={() => {
                  store.update((s) => removeTopic(s, item.id))
                  show()
                }}
              >
                确认删除主题
              </Button>
            </>
          ) : (
            <>
              {target && study.topics.length > 1 && (
                <Button tone="danger" icon={Trash2} label="删除主题" onClick={() => ask(true)} />
              )}
              <Button onClick={close}>取消</Button>
              <Button disabled={!name || duplicate} tone="primary" icon={Check} onClick={save}>
                保存主题
              </Button>
            </>
          )}
        </>
      }
    >
      {removing ? (
        <p>
          主题归纳会被删除，笔记将移至「{study.topics.find((t) => t.id !== item.id)?.title}
          」。此操作无法撤销。
        </p>
      ) : (
        <div className="lyrd-form lyx-stack" inert={discard}>
          <label className="lyx-field">
            主题名称
            <input
              placeholder="例如 方法差异"
              value={item.title}
              maxLength={80}
              onChange={(e) => edit({ ...item, title: e.target.value })}
            />
          </label>
          {duplicate && (
            <p role="alert" className="lyrd-issue">
              此主题名称已存在。
            </p>
          )}
          <label className="lyx-field">
            我的归纳
            <textarea
              value={item.thought}
              rows={7}
              maxLength={6000}
              placeholder="对照多篇原句后，我的判断是什么？还缺少什么依据？"
              onChange={(e) => edit({ ...item, thought: e.target.value })}
            />
          </label>
          <p className="lyx-muted">归纳作为个人观点保存，引用标记只附在已核对的原句旁。</p>
          {target && (
            <div className="lyx-wrap">
              <span className="lyx-muted">写作顺序 · 第 {index + 1} 个主题</span>
              <Button icon={ArrowUp} disabled={!index} onClick={() => move(-1)}>
                上移
              </Button>
              <Button icon={ArrowDown} disabled={index === study.topics.length - 1} onClick={() => move(1)}>
                下移
              </Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}

export function Guide() {
  const { show } = useRoom()
  return (
    <Dialog title="多篇研读使用说明" onClose={() => show()}>
      <div className="lyrd-form lyx-stack">
        <h4>
          <BookOpen size={16} /> 对照原页
        </h4>
        <p>
          在资料中把 PDF 放到 A、B
          窗。可以选同一篇的两页。两窗分别记住页码，开启联动会保持当前页差。小屏可切换 A、B，也可上下对照。
        </p>
        <p>
          在原页上选字，点「摘录」。复杂页面可切到「文字」，或打开单篇阅读器识别扫描页后再回来。只使用已有识别结果，不自动识字。
        </p>
        <h4>分清摘录和个人观点</h4>
        <p>
          原句必须是本页的连续文字，重复出现时需确认具体位置。排版换行、双栏、数字和公式务必对照图像。只记观点可以不选原句。
        </p>
        <p>在笔记中勾选两条即可一起回查。按主题整理摘录和观点，调整顺序，记录自己的归纳。</p>
        <p>
          可按来源和用途筛选，勾选后点「整理所选」批量归类或逐条核对原页。写作前请检查暂时隐藏的勾选项。
        </p>
        <p>遇到原件缺失可点「找回原件」，从已有作品或本机重新选择同一版 PDF。恢复关联后请重新核对。</p>
        <h4>
          <FilePlus size={16} /> 写作与输出
        </h4>
        <p>
          从已有文献库或文稿核对题录。写作前将重新比较原件、页序、文字位置和题录。只有人工核对并通过回查的原句才可输出。未绑定有效题录时只标为本机材料。
        </p>
        <p>
          工作集不验证研究结论，不从文件名推测出处。回查只使用本机资料，撤稿、更正及题录准确性仍需自行核实。
        </p>
      </div>
    </Dialog>
  )
}

export function Unsaved() {
  const { show, leaveInMemory, store, status } = useRoom()
  const { busy, run, error } = useTask()
  if (store.read().conflict) {
    const count = store.changedSets
    const save = () =>
      void run('核对工作集', async (signal) => {
        await store.resolveConflict()
        if (signal.aborted) return
        status(count ? '已另存当前窗口的修改，其他窗口的版本保持不变。' : '已载入本机最新的研读记录。')
        show()
      })
    return (
      <Dialog
        title="工作集在另一窗口更新"
        onClose={() => {
          if (!busy) show()
        }}
        footer={
          <>
            {error && (
              <p className="lyrd-issue" role="alert">
                {error}
              </p>
            )}
            <Button disabled={busy} onClick={() => show()}>
              返回
            </Button>
            <Button disabled={busy} tone="primary" onClick={save}>
              {busy ? '处理中…' : count ? '另存本窗副本' : '载入新版'}
            </Button>
          </>
        }
      >
        <p>
          {count
            ? `当前窗口有 ${count} 个工作集尚未写入。可将本窗的修改另存为独立工作集。不会覆盖其他窗口的记录，也不会恢复已删除的原工作集。`
            : '本窗没有未保存的笔记修改。载入新版会刷新资料和阅读位置。'}
        </p>
      </Dialog>
    )
  }
  return (
    <Dialog
      title="研读记录尚未保存"
      onClose={() => show()}
      footer={
        <>
          <Button tone="danger" onClick={leaveInMemory}>
            暂时返回
          </Button>
          <Button tone="primary" onClick={() => show()}>
            继续编辑
          </Button>
        </>
      }
    >
      <p>
        暂时返回会把未保存的内容留在当前账号的内存里，重载应用、退出或切换账号后可能丢失。建议先重试保存，或从「写作」导出所需内容。
      </p>
    </Dialog>
  )
}
