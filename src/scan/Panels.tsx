import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  CheckCheck,
  Copy,
  Crop,
  FileImage,
  Focus,
  ImagePlus,
  Layers,
  Maximize2,
  PenLine,
  Plus,
  Redo2,
  RotateCw,
  ScanLine,
  ScanText,
  Table2,
  Trash2,
  Undo2,
} from 'lucide-react'
import { toast, warn } from '../core/app'
import { IconButton } from '../ui/primitives'
import { platform } from '../platform'
import { entire, imageVersion, oriented, outdated, rotate, rotated, shape } from './geometry'
import type { Adjustment, Filter, ScanBook, ScanPage } from './contract'
import type { Archive } from './library'
import { masked, pageText } from './marks'

type AddProps = { pick: () => void; shoot: () => void; disabled: boolean }
export function InputButtons({ pick, shoot, disabled }: AddProps) {
  return (
    <>
      {platform.capturePage && (
        <button
          type="button"
          className="btn primary"
          data-scan-action="camera"
          onClick={shoot}
          disabled={disabled}
        >
          <Camera size={18} />
          拍照扫描
        </button>
      )}
      <button
        type="button"
        className={platform.capturePage ? 'btn' : 'btn primary'}
        data-scan-action="add"
        onClick={pick}
        disabled={disabled}
      >
        <ImagePlus size={18} />
        {platform.kind === 'android' ? '图片或 PDF' : '导入图片或 PDF'}
      </button>
    </>
  )
}

export function EmptyScan({ sample, ...input }: AddProps & { sample: () => void }) {
  return (
    <section className="lys-empty" aria-label="添加扫描页">
      <div className="lys-illustration" aria-hidden>
        <div className="lys-paper-back" />
        <div className="lys-paper-face">
          <span>
            <FileImage size={22} />
          </span>
          <b />
          <i />
          <i />
          <i />
          <i />
        </div>
        <span className="lys-beam" />
        <i />
        <i />
        <i />
        <i />
      </div>
      <h2>把纸上的内容带进工作台</h2>
      <p>
        {platform.kind === 'android'
          ? '拍照、选择多张图片，或从 PDF 中选页。'
          : '拖入图片或 PDF，也可以直接粘贴图片。'}
        <br />
        校正边界、遮挡隐私、手写标记，整理成 PDF。
      </p>
      <div className="lys-empty-actions">
        <InputButtons {...input} />
      </div>
      <button
        type="button"
        className="text-btn"
        onClick={sample}
        disabled={input.disabled}
        data-scan-action="sample"
      >
        <Layers size={15} />
        试用两页示例
      </button>
      <p className="lys-local">扫描件保存在当前设备，图像校正在本机完成</p>
    </section>
  )
}

const internal = 'application/x-lingyuan-page'
type PagesProps = {
  book: ScanBook
  page: ScanPage
  archive: Archive
  mobile: boolean
  pick: () => void
  remove: () => void
}
export function Pages({ book, page, archive, mobile, pick, remove }: PagesProps) {
  const index = book.pages.indexOf(page)
  const active = useRef<HTMLButtonElement>(null)
  const [target, over] = useState<number>()
  useEffect(() => {
    active.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [page.id, index])
  return (
    <aside className="lys-pages" aria-label="扫描页顺序">
      <div className="lys-page-title">
        <b>页面</b>
        <span>{book.pages.length}</span>
      </div>
      <div className="lys-rail">
        {book.pages.map((item, i) => (
          <button
            type="button"
            key={item.id}
            ref={item === page ? active : undefined}
            className="lys-thumb"
            data-scan-page={i + 1}
            aria-current={item === page ? 'page' : undefined}
            data-over={target === i}
            title={masked(item) ? '已遮挡扫描页' : item.name}
            aria-label={`第 ${i + 1} 页，${masked(item) ? '已遮挡扫描页' : item.name}`}
            onClick={() => archive.select(item.id)}
            draggable={!mobile}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData(internal, item.id)
            }}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(internal)) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              over(i)
            }}
            onDragEnd={() => over(undefined)}
            onDrop={(event) => {
              const from = event.dataTransfer.getData(internal)
              if (!from) return
              event.preventDefault()
              event.stopPropagation()
              archive.move(from, i)
              over(undefined)
            }}
            onKeyDown={(event) => {
              if (!event.altKey || !event.key.startsWith('Arrow')) return
              event.preventDefault()
              const previous = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
              archive.move(item.id, i + (previous ? -1 : 1))
            }}
          >
            <img
              draggable={false}
              src={item.thumb}
              alt=""
              style={
                item.marks?.length
                  ? undefined
                  : {
                      transform: `rotate(${item.rotation * 90}deg) scale(${item.rotation % 2 ? 0.82 : 1})`,
                    }
              }
            />
            <span>{i + 1}</span>
            {pageText(item).trim() && (
              <i title={outdated(item) ? '图像有更新' : '已录入文字'} data-outdated={outdated(item)}>
                <CheckCheck size={12} />
              </i>
            )}
          </button>
        ))}
        <button
          type="button"
          title="添加图片或 PDF"
          aria-label="添加图片或 PDF"
          className="lys-add-thumb"
          onClick={pick}
        >
          <Plus size={19} />
        </button>
      </div>
      <div className="lys-reorder">
        <IconButton
          size={16}
          label="前移一页"
          icon={mobile ? ArrowLeft : ArrowUp}
          disabled={index === 0}
          onClick={() => archive.move(page.id, index - 1)}
        />
        <IconButton
          size={16}
          label="后移一页"
          icon={mobile ? ArrowRight : ArrowDown}
          disabled={index === book.pages.length - 1}
          onClick={() => archive.move(page.id, index + 1)}
        />
        <IconButton size={16} label="移除本页" icon={Trash2} onClick={remove} />
      </div>
    </aside>
  )
}

export function adjustmentsOf(page: ScanPage): Adjustment {
  return { corners: page.corners, rotation: page.rotation, filter: page.filter }
}
export function useAdjustments(page: ScanPage, archive: Archive) {
  const [before, undoTo] = useState<Adjustment[]>([])
  const [after, redoTo] = useState<Adjustment[]>([])
  const current = adjustmentsOf(page)
  function change(patch: Partial<Adjustment>) {
    const next = { ...current, ...patch }
    if (imageVersion(next) === imageVersion(current)) return
    undoTo([...before.slice(-29), current])
    redoTo([])
    archive.update(page.id, next)
  }
  function undo() {
    const prev = before.at(-1)
    if (!prev) return
    redoTo([...after, current])
    undoTo(before.slice(0, -1))
    archive.update(page.id, prev)
  }
  function redo() {
    const next = after.at(-1)
    if (!next) return
    undoTo([...before, current])
    redoTo(after.slice(0, -1))
    archive.update(page.id, next)
  }
  return { change, undo, redo, canUndo: !!before.length, canRedo: !!after.length }
}

type Tools = ReturnType<typeof useAdjustments>
export function ImageTools({
  page,
  tools,
  crop,
  toggle,
  mark,
  index,
  count,
}: {
  page: ScanPage
  tools: Tools
  crop: boolean
  toggle: () => void
  mark: () => void
  index: number
  count: number
}) {
  const { width, height } = oriented(page)
  const output = shape(width, height, page.corners)
  const locked = !!page.marks?.length
  const reason = '请先移除本页的标记和遮挡，以免位置偏移'
  return (
    <div className="lys-image-tools">
      <span className="lys-page-index">
        {index} / {count}
      </span>
      <span className="lys-size">
        {output.width} × {output.height}
      </span>
      <div className="lys-grow" />
      <IconButton icon={Undo2} label="撤销调整" disabled={!tools.canUndo} onClick={tools.undo} />
      <IconButton icon={Redo2} label="重做调整" disabled={!tools.canRedo} onClick={tools.redo} />
      <span className="lys-divider" />
      <IconButton
        icon={RotateCw}
        label={locked ? reason : '顺时针旋转 90°'}
        disabled={locked}
        onClick={() => tools.change(rotated(page))}
      />
      {crop && (
        <>
          <IconButton
            icon={Focus}
            label={page.detected ? '自动找边' : '未找到可靠的纸张边界'}
            disabled={!page.detected}
            onClick={() => {
              if (page.detected) tools.change({ corners: rotate(page.detected, page.rotation) })
            }}
          />
          <IconButton
            icon={Maximize2}
            label="恢复整张图"
            onClick={() => tools.change({ corners: entire() })}
          />
        </>
      )}
      <button
        type="button"
        data-scan-action="crop"
        disabled={locked}
        title={locked ? reason : undefined}
        aria-pressed={crop}
        className={crop ? 'btn sm primary' : 'btn sm'}
        onClick={toggle}
      >
        {crop ? <Check size={15} /> : <Crop size={15} />}
        {crop ? '完成' : '裁切'}
      </button>
      <button
        type="button"
        className={locked ? 'btn sm primary' : 'btn sm'}
        data-scan-action="mark"
        aria-label="遮挡与手写标记"
        title="遮挡与手写标记"
        onClick={mark}
      >
        <PenLine size={15} />
        标记
      </button>
    </div>
  )
}

const filters: { code: Filter; label: string }[] = [
  { code: 'original', label: '原色' },
  { code: 'paper', label: '增强' },
  { code: 'gray', label: '灰度' },
  { code: 'mono', label: '黑白' },
]
export function DetailsPanel({
  page,
  tools,
  showText,
  textOpen,
  archive,
  ocr,
  table,
  remaining,
  pages,
}: {
  page: ScanPage
  tools: Tools
  showText: (v: boolean) => void
  textOpen: boolean
  archive: Archive
  ocr: (batch: boolean) => void
  table: () => void
  remaining: number
  pages: ScanPage[]
}) {
  const index = pages.indexOf(page)
  const total = pages.length
  const text = pageText(page)
  const chars = text.trim().length
  return (
    <aside className="lys-details" data-text={textOpen}>
      <h3 className="lys-detail-title">图像模式</h3>
      <div className="lys-filters" data-has-table={!!platform.recognizeLayout}>
        {filters.map(({ code, label }) => (
          <button
            type="button"
            key={code}
            data-scan-filter={code}
            aria-pressed={page.filter === code}
            onClick={() => tools.change({ filter: code })}
          >
            <i />
            <span>{label}</span>
          </button>
        ))}
        <button
          type="button"
          className="lys-open-text"
          data-scan-action="text"
          onClick={() => showText(true)}
        >
          <ScanText size={17} />
          {chars ? '校对' : '文字'}
        </button>
        {platform.recognizeLayout && (
          <button
            type="button"
            className="lys-open-table"
            data-scan-action="table"
            aria-label="识别本页表格"
            title="在本机识别表格，核对后创建工作簿"
            onClick={table}
          >
            <Table2 size={17} />
            识表
          </button>
        )}
      </div>
      <section className="lys-recognize" aria-label="本页文字">
        <header>
          <h3>{total > 1 ? `第 ${index + 1} 页` : '本页文字'}</h3>
          {total > 1 && (
            <>
              <IconButton
                icon={ArrowLeft}
                label="上一页文字"
                disabled={!index}
                size={15}
                onClick={() => archive.select(pages[index - 1].id)}
              />
              <IconButton
                icon={ArrowRight}
                label="下一页文字"
                disabled={index === total - 1}
                size={15}
                onClick={() => archive.select(pages[index + 1].id)}
              />
            </>
          )}
          <span className="lys-grow" />
          <span className="lys-count">{chars} 字</span>
          <IconButton
            icon={Copy}
            label="复制本页文字"
            disabled={!chars}
            onClick={() =>
              void navigator.clipboard
                .writeText(text)
                .then(() => toast('本页文字已复制'))
                .catch(warn)
            }
          />
          <button type="button" className="text-btn lys-close-text" onClick={() => showText(false)}>
            完成
          </button>
        </header>
        {outdated(page) && <div className="lys-warning">图像已调整。文字保留了上一版，请核对。</div>}
        <textarea
          value={text}
          spellCheck={false}
          data-scan-text=""
          aria-label="校对本页文字"
          placeholder={
            platform.recognizeText
              ? '点“识别本页”提取中英文，也可以在这里直接填写。'
              : '可在这里填写文字。客户端支持本机图像识别。'
          }
          onChange={(event) =>
            archive.update(page.id, {
              text: event.currentTarget.value,
              edited: true,
              textFor: imageVersion(page),
            })
          }
        />
        {platform.recognizeText && (
          <div className="lys-ocr-actions">
            <button type="button" className="btn sm" data-scan-action="ocr" onClick={() => ocr(false)}>
              <ScanLine size={16} />
              {chars ? '重新识别' : '识别本页'}
            </button>
            {total > 1 && remaining > 0 && (
              <button
                type="button"
                className="btn sm primary"
                data-scan-action="ocr-rest"
                onClick={() => ocr(true)}
              >
                识别余下 {remaining} 页
              </button>
            )}
          </div>
        )}
        <p>
          {masked(page)
            ? '仅识别遮挡后的图像，导出前请确认文字中没有敏感内容。'
            : '识别文字可能有误，请核对数字、专名和标点。'}
        </p>
      </section>
    </aside>
  )
}
