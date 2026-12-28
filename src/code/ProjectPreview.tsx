import { useEffect, useRef, useState } from 'react'
import { Monitor, RefreshCw, Smartphone, X } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { CodeWorkspace } from './workspace'
import { mountFrame, preparePage } from './preview'

export async function pagePreview(workspace: CodeWorkspace, path: string) {
  const { tabs, project } = workspace.getState()
  if (!project) throw new Error('请打开项目。')
  const load = async (target: string) =>
    tabs.find((file) => file.path === target)?.text ?? (await workspace.read(target, project.lease)).text
  const page = await preparePage({ path, text: await load(path) }, load)
  workspace.assertCurrent(project.lease)
  return { page, path }
}
export type Preview = Awaited<ReturnType<typeof pagePreview>>

export function ProjectPreview({
  preview,
  reload,
  close,
}: {
  preview: Preview
  reload: () => void
  close: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [phone, toggle] = useState(false)
  const [log, write] = useState('')
  useEffect(() => {
    const element = frame.current
    if (!element) return
    write('')
    return mountFrame(
      element,
      preview.page,
      (text, error) => {
        if (error) write((prev) => (prev + '\n' + text).trim().slice(-2048))
      },
      () => {},
    )
  }, [preview])
  return (
    <section className="lyc-preview" data-phone={phone}>
      <div className="lyc-mini-bar">
        <span>网页预览</span>
        <small>{preview.path}</small>
        <IconButton
          icon={phone ? Monitor : Smartphone}
          label={phone ? '自适应宽度' : '手机宽度'}
          size={15}
          onClick={() => toggle(!phone)}
          active={phone}
        />
        <IconButton icon={RefreshCw} label="按最新内容刷新" size={15} onClick={reload} />
        <IconButton icon={X} label="关闭预览" size={15} onClick={close} />
      </div>
      <div className="lyc-preview-body">
        <iframe ref={frame} title="隔离网页预览" sandbox="allow-scripts" referrerPolicy="no-referrer" />
      </div>
      {log && (
        <pre className="lyc-preview-log" role="alert">
          {log}
        </pre>
      )}
    </section>
  )
}
