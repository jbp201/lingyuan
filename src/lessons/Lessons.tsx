import { useState } from 'react'
import { ArrowRight, ChartColumn, ChevronRight, GraduationCap, FolderPlus } from 'lucide-react'
import { go, scope, safeError, useData } from '../core/app'
import type { ExampleSet } from '../catalog/samples'
import { Modal, Spinner, errorCaption } from '../ui/primitives'
import { practice, type Track } from './model'
import './lessons.css'

export default function Lessons({ pack }: { pack?: ExampleSet }) {
  const projects = useData((s) => s.projects)
  const [active, pick] = useState<Track>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const lesson = active && practice[active]
  const existing = projects
    .filter((p) => !!active && p.exercise?.track === active)
    .sort((a, b) => b.updated - a.updated)
  const create = async () => {
    if (!active || busy) return
    const owner = scope()
    wait(true)
    fail('')
    try {
      const { beginLesson } = await import('./create')
      await beginLesson(active, pack, owner)
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const close = () => {
    if (!busy) {
      pick(undefined)
      fail('')
    }
  }
  return (
    <>
      <h2 className="ly-learn-title">跟着项目做一遍</h2>
      <div className="ly-learn-cases">
        {(['campus', 'monthly'] as const).map((key) => {
          const item = practice[key],
            Icon = key === 'campus' ? GraduationCap : ChartColumn
          const ongoing = projects.find((p) => p.exercise?.track === key && !p.done)
          return (
            <button key={key} data-case={key} onClick={() => pick(key)}>
              <span className="ly-learn-series">
                <Icon size={18} />
                {item.kind} · 模拟练习
              </span>
              <b>{item.title}</b>
              <p>{item.description}</p>
              <span className="ly-learn-line">
                {item.files.length} 份作品 · {item.steps.length} 个问题
                <span>
                  {ongoing ? '继续练习' : '查看材料'}
                  <ArrowRight size={15} />
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {lesson && (
        <Modal
          title={lesson.title}
          hint="在项目空间创建可编辑副本。无需登录，不调用模型，不增加日程。"
          close={close}
          extra="ly-learn-create"
          foot={
            <>
              <button className="btn" onClick={close} disabled={busy}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={busy || (!pack && active === 'campus')}
                onClick={() => void create()}
              >
                {busy ? <Spinner /> : <FolderPlus size={16} />}
                {existing.length ? '另建练习项目' : '创建练习项目'}
              </button>
            </>
          }
        >
          {existing.length > 0 && (
            <>
              <b>已有练习</b>
              {existing.map((project) => (
                <button
                  key={project.id}
                  className="ly-learn-resume"
                  disabled={busy}
                  onClick={() => go('spaces', { project: project.id, projectTab: 'overview' })}
                >
                  <span>{project.title}</span>
                  <small>
                    {project.exercise?.correct.length} / {lesson.steps.length} 已核对
                  </small>
                  <ChevronRight size={16} />
                </button>
              ))}
            </>
          )}
          <p className="ly-learn-info">{lesson.goal}</p>
          <div className="ly-learn-items">
            {lesson.files.map((file, i) => (
              <div key={file.name}>
                <span>0{i + 1}</span>
                <b>{file.label}</b>
                <small>{file.name.split('.').pop()?.toUpperCase()}</small>
              </div>
            ))}
          </div>
          <p className="footnote">
            各份作品在创建后独立保存。修改一份文件不会同步改写其他作品。移除项目后，其文稿、表格和演示仍在作品库中。
          </p>
          {!pack && active === 'campus' && (
            <p className="footnote">还没有可用的科研练习材料。可关闭此窗口刷新目录。</p>
          )}
          {errorCaption(error)}
        </Modal>
      )}
    </>
  )
}
