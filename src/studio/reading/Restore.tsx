import { useEffect, useState } from 'react'
import { Link2 } from 'lucide-react'
import { Button, Dialog, Tabs } from '../shared'
import type { StudioSummary } from '../contract'
import { listStudioItems } from '../library'
import { check, readDocument, asMaterial, localPdf } from './documents'
import { useRoom } from './context'
import { maxFiles, restoreOriginal, sameOriginal, type Original, type Material } from './model'
import { useTask } from './useTask'

export function Restore({ clip }: { clip: Original }) {
  const { study, store, show, status, refresh } = useRoom()
  const [tab, change] = useState<'office' | 'file'>('office')
  const [options, list] = useState<StudioSummary[]>()
  const [chosen, select] = useState('')
  const [local, pick] = useState<File>()
  const { run, busy, progress, error, fail } = useTask()
  const count = study.clips.filter((item) => sameOriginal(item, clip)).length
  const close = () => {
    if (!busy) show()
  }
  useEffect(() => {
    let live = true
    void listStudioItems(store.owner)
      .then((all) => {
        if (!live) return
        const pdfs = all.filter((item) => item.kind === 'pdf')
        list(pdfs)
        if (pdfs.some((entry) => entry.id === clip.file)) select(clip.file)
      })
      .catch(() => {
        if (live) fail('暂时无法读取办公作品，请重试。')
      })
    return () => {
      live = false
    }
  }, [store, clip.file])
  function recover() {
    if (!clip.stamp) return
    void run('核对文件内容', async (signal) => {
      let file: Material
      let stamp: string
      if (tab === 'office') {
        const reader = await readDocument(store.owner, chosen, signal)
        file = asMaterial(reader, clip.page)
        stamp = reader.stamp
        await reader.close()
      } else {
        if (!local) return
        if (
          study.files.length >= maxFiles &&
          (!study.files.some((f) => f.id === clip.file) ||
            study.clips.some((c) => c.file === clip.file && !sameOriginal(c, clip)))
        )
          throw new Error('请先移出不用的资料再导入。')
        file = await localPdf(store.owner, local, signal, clip.stamp)
        stamp = clip.stamp
      }
      check(signal)
      store.update((s) => restoreOriginal(s, clip, file, stamp))
      store.saveSoon()
      refresh()
      show()
      status(count ? `已恢复 ${count} 条笔记的来源，请重新核对原句和题录。` : '原件已找回，请核对题录。')
    })
  }
  return (
    <Dialog
      title="找回原件"
      onClose={close}
      footer={
        <>
          {error && (
            <p role="alert" className="lyrd-issue">
              {error}
            </p>
          )}
          <Button disabled={busy} onClick={close}>
            取消
          </Button>
          <Button
            disabled={busy || (tab === 'office' ? !chosen : !local)}
            icon={Link2}
            tone="primary"
            onClick={recover}
          >
            {progress || '核对并恢复'}
          </Button>
        </>
      }
    >
      <div className="lyrd-form lyx-stack" inert={busy}>
        <strong>
          {clip.title} · {count} 条相关笔记
        </strong>
        <p>
          只接受与摘录时文件内容标识一致的
          PDF。同名文件与其他版本不会自动匹配。恢复后保留原句快照、观点和页码，清除原句核对标记。
        </p>
        <Tabs
          label="找回方式"
          value={tab}
          options={[
            ['office', '科研办公'],
            ['file', '本机文件'],
          ]}
          onChange={(v: 'office' | 'file') => {
            change(v)
            fail('')
          }}
        />
        {tab === 'office' ? (
          <>
            <label className="lyx-field">
              选择原 PDF
              <select value={chosen} onChange={(e) => select(e.target.value)}>
                <option value="">请选择</option>
                {options?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            {options && !options.length && (
              <p className="lyx-muted">没有可选 PDF。也可以重新导入本机原件。</p>
            )}
          </>
        ) : (
          <>
            <input
              className="lyrd-origin-file"
              type="file"
              aria-label="选择本机原件"
              accept=".pdf,application/pdf"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            <p className="lyrd-tip">
              匹配后将在科研办公保存独立 PDF 作品。旧文件内的 OCR 记录和单篇批注不会随新导入的 PDF
              自动恢复。
            </p>
          </>
        )}
      </div>
    </Dialog>
  )
}
