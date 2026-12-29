import { useLayoutEffect, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import {
  appearance,
  applyAppearance,
  palettes,
  standard,
  type Appearance,
  type Palette,
} from '../core/appearance'
import { show, toast } from '../core/app'
import { Modal, Toggle } from './primitives'

export default function AppearancePanel() {
  const [value, edit] = useState(appearance)
  const patch = (p: Partial<Appearance>) => edit((s) => ({ ...s, ...p }))
  const close = () => show({ activeDialog: undefined })
  useLayoutEffect(() => {
    applyAppearance(value)
    return () => applyAppearance()
  }, [value])
  return (
    <Modal
      title="配色与阅读"
      hint="预览这台设备的对话字号、行距和主题色。"
      extra="ly-reading"
      close={close}
      foot={
        <>
          <button className="btn" onClick={() => edit(standard)}>
            <RotateCcw size={14} />
            恢复默认
          </button>
          <button
            className="btn primary"
            onClick={() => {
              applyAppearance(value, true)
              close()
              toast('阅读偏好已保存。')
            }}
          >
            保存外观
          </button>
        </>
      }
    >
      <div className="ly-read-demo">
        <span>灵元 · 阅读预览</span>
        <p>把研究问题写成一句话，然后从文献中找出最有力的证据。</p>
        <small>01　文献笔记　·　2 条引用</small>
      </div>
      <div className="ly-swatches">
        {(Object.keys(palettes) as Palette[]).map((key) => (
          <button key={key} aria-pressed={value.color === key} onClick={() => patch({ color: key })}>
            <span style={{ background: palettes[key].color }}>
              {value.color === key && <Check size={18} />}
            </span>
            {palettes[key].name}
          </button>
        ))}
      </div>
      <label className="ly-read-slider">
        <span>正文字号</span>
        <input
          type="range"
          min={14}
          max={22}
          step={1}
          value={value.size}
          onChange={(e) => patch({ size: Number(e.target.value) })}
        />
        <b>{value.size}px</b>
      </label>
      <label className="ly-read-slider">
        <span>文字行距</span>
        <input
          type="range"
          min={1.5}
          max={2.1}
          step={0.1}
          value={value.leading}
          onChange={(e) => patch({ leading: Number(e.target.value) })}
        />
        <b>{value.leading.toFixed(1)}</b>
      </label>
      <div className="ly-read-row">
        <span>使用系统衬线字体</span>
        <Toggle value={value.serif} onChange={(serif) => patch({ serif })} label="使用系统衬线字体" />
      </div>
      <div className="ly-read-row">
        <span>加深说明文字与边框</span>
        <Toggle value={value.contrast} onChange={(contrast) => patch({ contrast })} label="提高对比度" />
      </div>
      <div className="ly-read-row">
        <span>减少界面动效</span>
        <Toggle value={value.still} onChange={(still) => patch({ still })} label="减少界面动效" />
      </div>
      <div className="ly-read-row">
        <span>减少透明效果</span>
        <Toggle value={value.solid} onChange={(solid) => patch({ solid })} label="减少透明效果" />
      </div>
      <p className="footnote">只调整本机显示。科研文稿、幻灯片和导出文件保留原排版。</p>
    </Modal>
  )
}
