import {
  ArrowLeftRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  PencilLine,
  Quote,
  StickyNote,
  Trash2,
} from 'lucide-react'
import { Button, Tabs } from '../../shared'
import { defaultTitle, labels, placeOf, textOf, textPosition, type Card } from './model'
import type { Purpose } from './PaperPicker'
import { PlotFields } from './PlotFields'

export function EditCard({
  card,
  names,
  patch,
  pick,
  book,
}: {
  card: Card
  names: boolean
  patch: (delta: Partial<Card>) => void
  pick: (purpose: Purpose) => void
  book: () => void
}) {
  const { material, statement, plot, remarks } = card
  const sourced = statement?.placement === 'title'
  const action = material.source === 'paper' ? () => pick('replace') : book
  const canExplain = material.kind === 'formula' || material.kind === 'figure'
  const placeholder = material.source === 'workbook' && !names ? '数据对照' : defaultTitle(card)
  function move(i: number, delta: -1 | 1) {
    const next = remarks.slice()
    next.splice(i + delta, 0, ...next.splice(i, 1))
    patch({ remarks: next })
  }
  return (
    <section className="lydf-edit lydf-stack">
      <div className="lyx-line lydf-wrap">
        <strong>本页材料 · {labels[material.kind]}</strong>
        <Button tone={material.problem ? 'soft' : 'plain'} icon={PencilLine} onClick={action}>
          重选材料
        </Button>
      </div>
      <div className="lydf-origin">
        <b>{material.source === 'paper' ? material.heading : material.title}</b>
        <span>{placeOf(material)}</span>
        {material.problem && (
          <p className="lyx-error" role="alert">
            {material.problem}
          </p>
        )}
        {material.source === 'paper' && !material.problem && material.kind === 'text' && (
          <>
            <blockquote>
              {card.span ? material.text.slice(card.span.start, card.span.end) : material.text}
            </blockquote>
            <Button icon={Quote} onClick={() => pick('crop')}>
              调整原文范围
            </Button>
          </>
        )}
        {material.source === 'paper' &&
          (material.kind === 'figure' || material.kind === 'table') &&
          material.caption && <p>{material.caption}</p>}
        {material.source === 'paper' && material.kind === 'formula' && <p>{material.text}</p>}
        <Button icon={ArrowLeftRight} onClick={material.source === 'paper' ? book : () => pick('replace')}>
          {material.source === 'paper' ? '改用工作簿数据' : '改用论文材料'}
        </Button>
      </div>
      <label className="lyx-field">
        本页标题
        <input
          aria-label="本页标题"
          value={sourced ? textOf(statement) : card.title}
          readOnly={sourced}
          maxLength={180}
          onChange={(e) => patch({ title: e.target.value })}
          placeholder={placeholder}
        />
        <small>
          {sourced
            ? '标题取自所选原文。移除引用后可改用自己的标题。'
            : '可填写自己的判断。留空沿用材料标题，不会从数字推断结论。'}
        </small>
      </label>
      {statement && (
        <div className="lydf-origin">
          <strong>
            {sourced ? '题名原句' : '图文说明'} · {textPosition(statement)}
          </strong>
          {statement.item.problem ? (
            <p className="lyx-error">{statement.item.problem}</p>
          ) : (
            <blockquote>{textOf(statement)}</blockquote>
          )}
          <div className="lyx-wrap">
            {!statement.item.problem && (!sourced || canExplain) && (
              <Button
                onClick={() =>
                  patch({ statement: { ...statement, placement: sourced ? 'aside' : 'title' } })
                }
              >
                {sourced ? '改作说明' : '改作标题'}
              </Button>
            )}
            <Button onClick={() => patch({ statement: undefined })}>移除原文关联</Button>
          </div>
        </div>
      )}
      <div className="lyx-wrap">
        <Button tone="outline" icon={BookOpen} onClick={() => pick('title')}>
          选原文作标题
        </Button>
        {canExplain && (
          <Button tone="outline" onClick={() => pick('aside')}>
            选原文作说明
          </Button>
        )}
      </div>
      {canExplain && <small>只保留一个关联片段，新选择会替换本页原有的标题原句或说明。</small>}
      <label className="lyx-field">
        单位或口径（显示在页脚）
        <input
          maxLength={40}
          placeholder="例如 单位为人次"
          value={card.unit}
          onChange={(e) => patch({ unit: e.target.value })}
        />
      </label>
      {material.kind === 'text' && (
        <Tabs
          label="正文表现"
          value={card.textStyle}
          onChange={(textStyle: 'quote' | 'bullets') => patch({ textStyle })}
          options={[
            ['quote', '原文段落'],
            ['bullets', '分行要点'],
          ]}
        />
      )}
      {plot && !material.problem && (
        <PlotFields item={material} plot={plot} change={(plot) => patch({ plot })} />
      )}
      <hr />
      <div className="lyx-line lydf-wrap">
        <strong>
          <StickyNote size={15} /> 讲者备注
        </strong>
        <Button tone="soft" onClick={() => pick('notes')}>
          附原文到备注
        </Button>
      </div>
      <label className="lyx-field">
        我的讲稿
        <textarea
          aria-label="我的讲稿"
          rows={5}
          value={card.notes}
          placeholder="自己要说的话、限制或可能被问到的问题"
          onChange={(e) => patch({ notes: e.target.value })}
        />
      </label>
      {remarks.map((part, i) => (
        <div className="lydf-origin" key={i}>
          <small>
            {part.item.kind === 'speaker' ? '原稿讲稿' : '原文摘录'} · {textPosition(part)}
          </small>
          {part.item.problem ? (
            <p className="lyx-error">{part.item.problem}</p>
          ) : (
            <blockquote>{textOf(part)}</blockquote>
          )}
          <div className="lyx-wrap">
            <Button
              label={`上移备注 ${i + 1}`}
              icon={ChevronUp}
              disabled={!i}
              onClick={() => move(i, -1)}
            />
            <Button
              label={`下移备注 ${i + 1}`}
              icon={ChevronDown}
              disabled={i === remarks.length - 1}
              onClick={() => move(i, 1)}
            />
            <Button
              label={`移除备注 ${i + 1}`}
              icon={Trash2}
              onClick={() => patch({ remarks: remarks.filter((_, j) => j !== i) })}
            />
          </div>
        </div>
      ))}
      <small>
        备注保存在新演示里。数据续页只在首张附讲稿。想公开分发时，导出 PPTX 前可关闭「包含演讲备注」。
      </small>
    </section>
  )
}
