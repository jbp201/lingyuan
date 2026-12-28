import { useCallback, useEffect, useRef, useState } from 'react'
import { ClipboardCheck, Download, FileCheck2, LoaderCircle, Search, ShieldCheck } from 'lucide-react'
import { isDesktop } from '../../../platform'
import { saveNewDesktopFile } from '../../../platform/desktop'
import { errorText } from '../../model'
import { Button, Dialog, useStudio } from '../../shared'
import { replacementProblem, type Options } from './checks'
import type { SubmissionProps } from './contract'
import { Findings, ParagraphList, Pictures } from './Findings'
import { fields, prepare, type Draft } from './prepare'
import { finish, type Copy } from './package'
import './submission.css'

export type { SubmissionProps } from './contract'
type Phase = '正在排版并检查' | '正在生成并复检' | '正在保存'

export default function SubmissionCheck({ title, paper, close, locate }: SubmissionProps) {
  const { save, notify } = useStudio()
  const [options, configure] = useState<Options>({
    input: '',
    flexible: true,
    contacts: true,
    pictures: false,
  })
  const [selected, select] = useState(new Set<string>())
  const [replacement, replace] = useState('〔已隐去〕')
  const [draft, show] = useState<Draft>()
  const [copy, ready] = useState<Copy>()
  const [error, fail] = useState('')
  const [busy, wait] = useState<Phase>()
  const original = useRef({ title, paper })
  const active = useRef<AbortController | undefined>(undefined)
  const panel = useRef<HTMLDivElement>(null)
  const stale = original.current.paper !== paper || original.current.title !== title
  const threads = paper.review?.threads ?? []
  const replies = threads.reduce((n, thread) => n + thread.replies.length, 0)
  const known = fields(paper)
  const hasImages = !!Object.keys(paper.figures ?? {}).length
  const invalid = draft && !copy ? replacementProblem(replacement, selected, options.flexible) : ''
  const jump = useCallback<NonNullable<SubmissionProps['locate']>>(
    (locator) => {
      close()
      locate?.(locator)
    },
    [close, locate],
  )

  useEffect(() => {
    if (stale) {
      active.current?.abort()
      wait(undefined)
    }
  }, [stale])
  useEffect(() => {
    const stop = () => active.current?.abort()
    window.addEventListener('lingyuan:scope-leave', stop)
    window.addEventListener('lingyuan:sign-out', stop)
    return () => {
      stop()
      window.removeEventListener('lingyuan:scope-leave', stop)
      window.removeEventListener('lingyuan:sign-out', stop)
    }
  }, [])
  useEffect(() => {
    const scroll = panel.current?.closest('.lyx-dialog-content')
    if (scroll) scroll.scrollTop = 0
  }, [draft, copy])

  function dismiss() {
    if (busy === '正在保存') return
    active.current?.abort()
    close()
  }
  async function run(phase: Phase, action: (signal: AbortSignal) => Promise<void>) {
    if (active.current || stale) return
    const controller = (active.current = new AbortController())
    wait(phase)
    fail('')
    try {
      await new Promise<void>((resume) => window.setTimeout(resume, 0))
      controller.signal.throwIfAborted()
      await action(controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) fail(errorText(error))
    } finally {
      active.current = undefined
      if (!controller.signal.aborted) wait(undefined)
    }
  }
  function submit() {
    if (copy) {
      void run('正在保存', async (signal) => {
        if (isDesktop) {
          await saveNewDesktopFile(
            copy.filename + '.docx',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            copy.bytes,
          )
          if (!signal.aborted) notify('已保存送审副本')
        } else await save(copy.filename, 'docx', copy.bytes)
        if (!signal.aborted) close()
      })
    } else if (draft) {
      void run('正在生成并复检', async (signal) => {
        const result = finish(draft.files, selected, options.flexible, options.pictures, replacement)
        if (!signal.aborted) ready(result)
      })
    } else {
      void run('正在排版并检查', async (signal) => {
        const report = await prepare(paper, options, signal)
        if (!signal.aborted) show(report)
      })
    }
  }
  function back() {
    fail('')
    if (copy) ready(undefined)
    else if (draft) {
      show(undefined)
      select(new Set())
    } else dismiss()
  }
  return (
    <Dialog
      title="论文送审检查"
      wide
      onClose={dismiss}
      footer={
        <>
          {(stale || error || invalid) && (
            <p role="alert" className="lyx-error lysub-problem">
              {stale ? '原文已变化，请关闭窗口后重新检查。' : error || invalid}
            </p>
          )}
          {busy ? (
            <>
              <span role="status" className="lyx-inline lyx-flex">
                <LoaderCircle size={16} className="lyx-spin" />
                {busy}
              </span>
              {busy !== '正在保存' && <Button onClick={dismiss}>取消</Button>}
            </>
          ) : (
            <>
              <Button onClick={back}>{copy ? '返回勾选' : draft ? '调整检查词' : '取消'}</Button>
              <Button
                tone="primary"
                icon={copy ? Download : draft ? FileCheck2 : Search}
                disabled={stale || !!invalid}
                onClick={submit}
              >
                {copy ? '保存 Word 副本' : draft ? '生成并复检' : '开始检查'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lysub-root lyx-stack" ref={panel} inert={!!busy || stale} data-submission="">
        {!draft ? (
          <>
            <div className="lysub-intro">
              <ShieldCheck size={23} />
              <div>
                <strong>只在本机处理，原件保留</strong>
                <p className="lyx-muted">
                  从「{title || '当前文稿'}」的正文重新生成 Word。检查词仅用于本次操作。
                </p>
              </div>
            </div>
            <div className="lysub-removed">
              <strong>副本不带入</strong>
              <p>
                作品名称、作者属性、自动封面、署名页眉及外部链接地址。链接显示文字和正文中的网址会保留。
              </p>
              <p>
                {threads.length} 条批注、{replies} 条回复、{paper.review?.versions.length ?? 0}{' '}
                个历史版本，以及题录私人笔记。
              </p>
            </div>
            <label className="lyx-field">
              要排查的文字 · 每行一项
              <textarea
                aria-label="检查词"
                spellCheck={false}
                autoComplete="off"
                rows={4}
                value={options.input}
                placeholder={'输入姓名、学院、项目编号等\n也可以加入英文名、缩写或邮箱'}
                onChange={(e) => configure({ ...options, input: e.target.value })}
              />
            </label>
            {known.length > 0 && (
              <div className="lyx-wrap">
                <Button
                  tone="soft"
                  onClick={() =>
                    configure({
                      ...options,
                      input: [
                        ...new Set(
                          [...options.input.split('\n').map((line) => line.trim()), ...known].filter(
                            Boolean,
                          ),
                        ),
                      ].join('\n'),
                    })
                  }
                >
                  加入作者和封面字段
                </Button>
                <span className="lyx-muted">可在上方逐项修改</span>
              </div>
            )}
            <div className="lysub-options">
              <label className="lyx-check">
                <input
                  type="checkbox"
                  checked={options.flexible}
                  onChange={(e) => configure({ ...options, flexible: e.target.checked })}
                />
                忽略空格、英文字母大小写和全半角差异
              </label>
              <label className="lyx-check">
                <input
                  type="checkbox"
                  checked={options.contacts}
                  onChange={(e) => configure({ ...options, contacts: e.target.checked })}
                />
                同时查找疑似邮箱、手机号和 ORCID
              </label>
              {hasImages && (
                <label className="lyx-check">
                  <input
                    type="checkbox"
                    checked={options.pictures}
                    onChange={(e) => configure({ ...options, pictures: e.target.checked })}
                  />
                  保留可重新编码的本机插图，我会逐图检查
                </label>
              )}
            </div>
            <p className="lysub-warning">
              {options.pictures
                ? '图片内的文字、水印和二维码不会自动处理。'
                : '默认去掉插图，保留可提取的图注。'}
              请按实际送审要求核对手写封面、致谢、自引、署名和资助信息。不能保证完全匿名。
            </p>
          </>
        ) : !copy ? (
          <>
            <div className="lyx-field">
              <label htmlFor="lysub-replacement">勾选文字统一替换为</label>
              <input
                id="lysub-replacement"
                value={replacement}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => replace(e.target.value)}
              />
            </div>
            <Findings
              draft={draft}
              selected={selected}
              select={select}
              raw={paper.text}
              jump={locate ? jump : undefined}
            />
            <p className="lysub-warning">
              只检查段落内的字面匹配。缩写、音译、跨段信息、手写封面和自引请人工核对。
              {locate && '定位原文会退出本次检查。'}
            </p>
          </>
        ) : (
          <>
            <div className="lysub-intro">
              <ClipboardCheck size={24} />
              <div>
                <strong>{copy.filename}.docx</strong>
                <p className="lyx-muted">
                  {copy.count} 处替换 · {draft.footnotes} 个脚注 · {draft.converted} 个原生公式 ·{' '}
                  {copy.figures} 个图像文件
                </p>
              </div>
            </div>
            <p>
              {selected.size
                ? `已复检实际 Word 包，未在段落文字中发现勾选的 ${selected.size} 项。`
                : '未勾选检查词，本次不替换正文。'}
              已移除文档属性、自动封面、署名页眉和审阅记录。
            </p>
            {draft.links > 0 && <p className="lyx-muted">已将 {draft.links} 处外部链接转为显示文字。</p>}
            {draft.report.findings.length > selected.size && (
              <p className="lysub-warning">
                还有 {draft.report.findings.length - selected.size} 项未勾选，相关信息可能保留在文中。
              </p>
            )}
            <ParagraphList values={copy.changed} title="查看替换后的实际段落" />
            <Pictures draft={draft} />
            {!!draft.warnings.length && (
              <p className="lysub-warning">
                另有 {draft.warnings.length} 处公式或脚注排版提示，请返回勾选页核对。
              </p>
            )}
            <p className="lysub-warning">
              检查无法保证完全匿名。请打开保存的副本，核对文件名、正文、图表、脚注、题录及排版，并按学校或期刊的要求提交。
            </p>
          </>
        )}
      </div>
    </Dialog>
  )
}
