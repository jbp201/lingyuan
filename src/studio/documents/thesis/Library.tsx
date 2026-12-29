import { useEffect, useRef, useState } from 'react'
import { Download, FileSearch, FolderOpen, Save, Trash2, Upload } from 'lucide-react'
import { Button, useStudio } from '../../shared'
import { errorText } from '../../model'
import { addProfile, deleteProfile, profiles, type Profile } from './profiles'
import { validFormat, type Format } from './schema'
import type { Proposal } from './Exchange'
import { readFormat } from './format-file'

interface Props {
  format: Format
  load: (value: Format) => void
  lock: (state: boolean) => void
  stage: (proposal: Proposal) => void
}
export function Library({ format, load, lock, stage }: Props) {
  const { scope } = useStudio()
  const file = useRef<HTMLInputElement>(null)
  const json = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  const [items, list] = useState<Profile[]>()
  const [name, type] = useState('')
  const [message, note] = useState('')
  const [error, fail] = useState('')
  const [remove, ask] = useState('')
  useEffect(() => {
    let live = true
    alive.current = true
    const leave = () => {
      alive.current = false
    }
    void profiles(scope)
      .then((rows) => {
        if (live) list(rows)
      })
      .catch(() => {
        if (live) fail('暂时无法读取本机排版方案，已有方案未覆盖。')
      })
    window.addEventListener('lingyuan:scope-leave', leave)
    return () => {
      live = false
      leave()
      window.removeEventListener('lingyuan:scope-leave', leave)
    }
  }, [scope])
  async function task(work: () => Promise<void>) {
    fail('')
    note('')
    lock(true)
    try {
      await work()
    } catch (e) {
      if (alive.current) fail(errorText(e))
    } finally {
      if (alive.current) lock(false)
    }
  }
  function inspect(input: File, profile = false) {
    void task(async () => {
      const result: Proposal = profile
        ? { kind: 'import', format: await readFormat(input) }
        : { kind: 'word', ...(await (await import('./sample')).fromFile(input, format)) }
      if (alive.current) stage(result)
    })
  }
  function save() {
    void task(async () => {
      const next = await addProfile(scope, name, format)
      if (!alive.current) return
      list(next)
      type('')
      note('已保存排版方案。此操作不会改动当前文稿。')
    })
  }
  function erase(id: string) {
    void task(async () => {
      const next = await deleteProfile(scope, id)
      if (!alive.current) return
      list(next)
      ask('')
      note('方案已删除。已经套用此格式的文稿保持原样。')
    })
  }
  return (
    <div className="lyx-stack">
      <strong>读取本机 Word 范例</strong>
      <p>
        尝试识别正文与标题样式、末节页边距、页码格式和目录级别。只提取可识别的格式值，不带入正文、图片、署名、页眉文字或模板中的外部内容。
      </p>
      <input
        type="file"
        accept=".docx,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.wordprocessingml.template"
        ref={file}
        hidden
        aria-label="选择 Word 排版范例"
        onChange={(e) => {
          const input = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (input) inspect(input)
        }}
      />
      <div>
        <Button tone="outline" icon={FileSearch} onClick={() => file.current?.click()}>
          选择 DOCX 或 DOTX
        </Button>
      </div>
      <hr />
      <strong>在另一台设备复用格式</strong>
      <p>导出当前排版草稿，或预览其他设备生成的格式文件。文件不含方案名、个人字段、正文或题录。</p>
      <input
        ref={json}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="选择排版方案 JSON"
        onChange={(e) => {
          const selected = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (selected) inspect(selected, true)
        }}
      />
      <div className="lyx-wrap lyth-exchange">
        <Button icon={Upload} tone="outline" onClick={() => json.current?.click()}>
          导入格式 JSON
        </Button>
        <Button
          icon={Download}
          tone="outline"
          disabled={!validFormat(format)}
          onClick={() => stage({ kind: 'export', format })}
        >
          导出格式 JSON
        </Button>
      </div>
      {error && (
        <p className="lyx-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="lyth-tip" role="status">
          {message}
        </p>
      )}
      <hr />
      <strong>把当前设置保存为本机方案</strong>
      <p>
        可在其他文稿复用字体、段落、边距、目录、页码、标题和图表规则。不会保存正文、署名、封面字段、题录、章节起点或截止位置。
      </p>
      <label className="lyx-field">
        方案名称
        <input
          maxLength={60}
          placeholder="如 学院论文格式 2026"
          value={name}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <div>
        <Button
          icon={Save}
          tone="outline"
          disabled={!name.trim() || !items || !validFormat(format)}
          onClick={save}
        >
          保存方案
        </Button>
      </div>
      <small>按当前账号加密保存在本机。请勿在名称里填写姓名或学号。方案名称不会写入文稿。</small>
      {items?.map((item) => (
        <div className="lyth-profile" key={item.id}>
          <div>
            <strong>{item.name}</strong>
            <small>
              {item.format.font} · {item.format.points} 磅 ·{' '}
              {item.format.rules.table === 'three' ? '三线表' : '网格表'} ·{' '}
              {new Date(item.updated).toLocaleDateString()}
            </small>
          </div>
          {remove === item.id ? (
            <div className="lyx-wrap">
              <Button onClick={() => ask('')}>取消</Button>
              <Button tone="danger" onClick={() => erase(item.id)}>
                确认删除
              </Button>
            </div>
          ) : (
            <div className="lyx-wrap">
              <Button
                tone="soft"
                icon={FolderOpen}
                label={'载入 ' + item.name}
                onClick={() => load(item.format)}
              >
                载入
              </Button>
              <Button label={'删除 ' + item.name} icon={Trash2} onClick={() => ask(item.id)} />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
