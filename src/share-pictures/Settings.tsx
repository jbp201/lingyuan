import { Check } from 'lucide-react'
import {
  heights,
  linkLabels,
  paperNames,
  width,
  type LinkStyle,
  type Paper,
  type Shape,
  type Style,
} from './model'

const formatNames: Record<Shape, string> = { scroll: '群聊长图', pages: '分页 3:4', story: '竖版 9:16' }
export function Settings({ style, patch }: { style: Style; patch: (next: Partial<Style>) => void }) {
  return (
    <div className="lypic-settings">
      <b>纸张</b>
      <div className="lypic-papers" role="group" aria-label="纸张风格">
        {(Object.keys(paperNames) as Paper[]).map((paper) => (
          <button
            key={paper}
            data-paper={paper}
            aria-pressed={style.paper === paper}
            onClick={() => patch({ paper })}
          >
            <span aria-hidden className="lypic-mini">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>
              {paperNames[paper]}
              {style.paper === paper && <Check size={14} aria-hidden />}
            </span>
          </button>
        ))}
      </div>
      <b>成图尺寸</b>
      <div className="lypic-formats" role="group" aria-label="图片比例">
        {(Object.keys(formatNames) as Shape[]).map((shape) => (
          <button key={shape} aria-pressed={style.shape === shape} onClick={() => patch({ shape })}>
            <b>{formatNames[shape]}</b>
            <small>{shape === 'scroll' ? '高度自适应' : width + ' × ' + heights[shape]}</small>
          </button>
        ))}
      </div>
      <p className="lypic-help">
        {style.shape === 'scroll'
          ? '单张最长 7200 像素，过长时会自动分张。'
          : '按固定比例分页，表格跨页时会重排表头。'}
        内容较宽的表格会改为逐行展示。
      </p>
      <div className="lypic-between lypic-sizing">
        <b>文字大小</b>
        <div className="lypic-switches" role="group" aria-label="文字大小">
          <button aria-pressed={!style.large} onClick={() => patch({ large: false })}>
            标准
          </button>
          <button aria-pressed={style.large} onClick={() => patch({ large: true })}>
            大字
          </button>
        </div>
      </div>
      <label className="lypic-checkbox">
        <input type="checkbox" checked={style.roles} onChange={(e) => patch({ roles: e.target.checked })} />
        多条消息标明提问和回复
      </label>
      <label className="lypic-label">
        正文网址
        <select
          className="lypic-field"
          value={style.links}
          onChange={(e) => patch({ links: e.target.value as LinkStyle })}
        >
          {(Object.keys(linkLabels) as LinkStyle[]).map((key) => (
            <option key={key} value={key}>
              {linkLabels[key]}
            </option>
          ))}
        </select>
      </label>
      <p className={style.links === 'path' ? 'lypic-warn' : 'lypic-help'}>
        保留链接说明文字，不加载外部网页或图片。
        {style.links === 'path'
          ? '网址只保留站点和可识别的路径。路径中可能出现姓名等信息，请逐一检查。'
          : '移除查询参数和网址片段。'}
      </p>
      <label className="lypic-label">
        额外遮盖词 <small>标题和所选消息均生效</small>
        <textarea
          className="lypic-field"
          rows={3}
          placeholder="例如姓名、学校、项目名，每行一个"
          maxLength={6100}
          autoComplete="off"
          spellCheck={false}
          value={style.words}
          onChange={(e) => patch({ words: e.target.value })}
        />
      </label>
      <p className="lypic-help">按文字匹配，较长的词优先。不会更改原消息。也可在成图上拖框补遮。</p>
    </div>
  )
}
