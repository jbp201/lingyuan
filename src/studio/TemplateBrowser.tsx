import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Button, Dialog, icons, useStudio } from './shared'
import { templates } from './templates'
import { moreTemplates } from './more-templates'
import { kindNames, type AuthoringKind } from './model'

const all = [...moreTemplates, ...templates]

export function TemplateBrowser({ close }: { close: () => void }) {
  const [type, setType] = useState<AuthoringKind | 'all'>('all')
  const [active, setActive] = useState(moreTemplates[0])
  const { start } = useStudio()
  const content = useMemo(() => active.create(), [active])
  const filtered = all.filter((item) => type === 'all' || item.kind === type)
  return (
    <Dialog
      title="工作模板"
      wide
      onClose={close}
      footer={
        <>
          <span className="lyx-muted lyx-flex">创建独立副本，可自由修改。</span>
          <Button
            icon={ArrowRight}
            tone="primary"
            onClick={() => {
              close()
              start(active.title, content)
            }}
          >
            使用模板
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-filter">
          {(['all', 'document', 'sheet', 'slides', 'research'] as const).map((kind) => (
            <button
              type="button"
              key={kind}
              aria-pressed={kind === type}
              onClick={() => {
                setType(kind)
                if (kind !== 'all' && kind !== active.kind) setActive(all.find((t) => t.kind === kind)!)
              }}
            >
              {kind === 'all' ? '全部' : kindNames[kind]}
            </button>
          ))}
        </div>
        <div className="lyx-library-picker">
          <div className="lyx-template-list">
            {filtered.map((item) => {
              const Icon = icons[item.kind]
              return (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={active.id === item.id}
                  onClick={() => setActive(item)}
                >
                  <Icon size={16} />
                  <span>{item.title}</span>
                </button>
              )
            })}
          </div>
          <div className="lyx-template-info">
            <h3>{active.title}</h3>
            <p className="lyx-muted">{active.hint}</p>
            {content.kind === 'document' && (
              <div className="lyx-mini-sheet">
                {content.text
                  .split('\n')
                  .filter((line) => line.trim() && !line.startsWith('| ---'))
                  .slice(0, 11)
                  .map((line, i) =>
                    line.startsWith('#') ? (
                      <strong key={i}>{line.replace(/^#+ /, '')}</strong>
                    ) : (
                      <p key={i}>{line.replaceAll('**', '')}</p>
                    ),
                  )}
              </div>
            )}
            {content.kind === 'sheet' && (
              <div className="lyx-mini-sheet">
                <strong>工作表字段</strong>
                <div className="lyx-wrap">
                  {content.sheets[0].rows[0]?.map((cell, i) => (
                    <span key={i}>{cell}</span>
                  ))}
                </div>
                {content.sheets[0].message && (
                  <>
                    <strong>通知模板</strong>
                    <p>{content.sheets[0].message}</p>
                  </>
                )}
              </div>
            )}
            {content.kind === 'slides' && (
              <div className="lyx-mini-sheet">
                <strong>{content.slides.length} 页演示提纲</strong>
                {content.slides.map((slide, i) => (
                  <p key={i}>
                    {i + 1}. {slide.title}
                  </p>
                ))}
              </div>
            )}
            {content.kind === 'research' && (
              <div className="lyx-mini-sheet">
                <strong>空白文献库</strong>
                <p>在 Crossref、OpenAlex 与 Europe PMC 检索公开题录，或导入自己的文献记录。</p>
                <p>勾选感兴趣的文献，再导出为可编辑的证据对照矩阵。</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
