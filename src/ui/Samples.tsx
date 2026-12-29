import { useEffect, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  Download,
  FileArchive,
  FileText,
  Presentation,
  RefreshCw,
  Table2,
} from 'lucide-react'
import { go, openStudio, safeError, scope, toast } from '../core/app'
import { isDesktop, platform } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import { bytesOf, fetchSamples, type Example, type ExampleSet } from '../catalog/samples'
import { formatBytes } from '../shared/lan'
import { Empty, IconButton, Page, Spinner, errorCaption } from './primitives'
import './samples.css'
import Lessons from '../lessons/Lessons'

const types = {
  docx: {
    kind: 'document',
    icon: FileText,
    tone: 'blue',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  pptx: {
    kind: 'slides',
    icon: Presentation,
    tone: 'rose',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  xlsx: {
    kind: 'sheet',
    icon: Table2,
    tone: 'teal',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  zip: { kind: 'archive', icon: FileArchive, tone: 'amber', mime: 'application/zip' },
} as const
const extension = (file: Example) => file.name.split('.').at(-1) as keyof typeof types
export default function Samples() {
  const [pack, set] = useState<ExampleSet>()
  const [loading, busy] = useState(false)
  const [attempt, refresh] = useState(0)
  const [reading, read] = useState('')
  const [error, problem] = useState('')
  useEffect(() => {
    const ctrl = new AbortController()
    let live = true
    const timer = setTimeout(() => ctrl.abort(), 18000)
    busy(true)
    problem('')
    void fetchSamples(attempt > 0, set, ctrl.signal)
      .catch((e) => {
        if (live) problem(ctrl.signal.aborted ? '暂时无法更新练习资料。' : safeError(e))
      })
      .finally(() => {
        clearTimeout(timer)
        if (live) busy(false)
      })
    return () => {
      live = false
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [attempt])
  const use = async (item: Example, download = false) => {
    const owner = scope()
    read(item.name)
    problem('')
    try {
      const bytes = await bytesOf(item)
      if (owner !== scope()) return
      const ext = extension(item)
      const { kind, mime } = types[ext]
      const name = item.title + '.' + ext
      if (download || kind === 'archive') {
        const save = isDesktop ? saveNewDesktopFile : platform.saveFile
        await save(name, mime, bytes)
        toast('已保存练习文件。')
      } else {
        openStudio({ kind, title: item.title + ' · 练习副本', file: { name, bytes } })
      }
    } catch (e) {
      problem(safeError(e))
    } finally {
      read('')
    }
  }
  return (
    <Page
      title="练习材料"
      caption="从一份真实可编辑的文件开始。所有数据与批注均为模拟内容。"
      action={
        <IconButton
          icon={RefreshCw}
          label="刷新练习材料"
          disabled={loading || !!reading}
          onClick={() => refresh(attempt + 1)}
        />
      }
    >
      <Lessons pack={pack} />
      <div className="ly-samples-intro">
        <BookOpen size={24} />
        <div>
          <b>从数据到答辩</b>
          <p>先在核对表中改一次时长，再对照论文中的均值和标准差。各份样例独立保存，不会互相改写。</p>
        </div>
      </div>
      <div className="section-line">
        <span>
          {pack && (
            <>
              <Check size={14} /> 已验证 {pack.items.length} 份材料，可离线打开
            </>
          )}
          {loading && <Spinner />}
        </span>
        <button className="text-btn" onClick={() => go('studio')}>
          我的作品
          <ArrowRight size={14} />
        </button>
      </div>
      {errorCaption(error)}
      {pack ? (
        <div className="ly-samples">
          {pack.items.map((item) => {
            const ext = extension(item)
            const { kind, icon: Icon, tone } = types[ext]
            return (
              <section key={item.name}>
                <div className="row spread">
                  <span className={'tone ' + tone}>
                    <Icon size={19} />
                  </span>
                  <small>
                    {item.category} · {ext.toUpperCase()} · {formatBytes(item.bytes)}
                  </small>
                </div>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                <div className="row spread">
                  <button className="text-btn" disabled={!!reading} onClick={() => void use(item)}>
                    {reading === item.name ? <Spinner /> : null}
                    {kind === 'archive' ? '保存源码' : '打开练习副本'}
                    <ArrowRight size={15} />
                  </button>
                  {kind !== 'archive' && (
                    <IconButton
                      icon={Download}
                      label={'保存' + item.title}
                      size={16}
                      disabled={!!reading}
                      onClick={() => void use(item, true)}
                    />
                  )}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        !loading && (
          <Empty
            icon={BookOpen}
            title="暂时没有可用的练习材料"
            hint="请尝试刷新材料，或先到科研办公选择内置模板。"
            action={
              <button className="btn" onClick={() => go('studio')}>
                使用本机模板
              </button>
            }
          />
        )
      )}
      <p className="footnote">
        直接打开会在科研办公中创建新副本。导入复杂文件时，部分格式可能变化。使用保存按钮可取得原始练习文件。
      </p>
    </Page>
  )
}
