import { useEffect, useState } from 'react'
import {
  Boxes,
  Box,
  Braces,
  Copy,
  Download,
  FileUp,
  ImageDown,
  Plus,
  Sparkles,
  Trash2,
  Triangle,
} from 'lucide-react'
import { Confirm, IconButton, Modal } from '../ui/primitives'
import { sceneGuide } from './agent'
import { listScenes, removeScene, type SceneCard } from './library'
import { presets } from './presets'
import { emptyScene, safeTitle, type SaveFile, type SceneData } from './scene'
import type { InspectorProps } from './Properties'
import { exportAsset } from './io'
import { parseScene } from './parse'
import observatory from './previews/headland.webp'
import museum from './previews/gallery.webp'
import radio from './previews/radio.webp'
import helix from './previews/helix.webp'

const covers = { headland: observatory, gallery: museum, radio, helix }
const stamp = (ms: number) => new Date(ms).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })

interface CollectionProps {
  scope: string
  current: string
  close: () => void
  open: (id: string) => void
  create: (scene: SceneData) => void
  importFile: () => void
  copy: () => void
}

export function Collection({ scope, current, open, create, close, copy, importFile }: CollectionProps) {
  const [cards, setCards] = useState<SceneCard[]>([])
  const [failed, warn] = useState('')
  const [deleting, remove] = useState<SceneCard>()
  useEffect(() => {
    let active = true
    void listScenes(scope)
      .then((data) => {
        if (active) setCards(data)
      })
      .catch(() => {
        if (active) warn('无法读取作品列表。')
      })
    return () => {
      active = false
    }
  }, [scope])
  return (
    <Modal title="我的创作" hint="本机项目与可编辑场景模板" wide extra="lyg-modal" close={close}>
      <div className="lyg-quick-row">
        <button
          className="btn sm primary"
          onClick={() => {
            const blank = emptyScene()
            blank.lighting.grid = true
            create(blank)
          }}
        >
          <Plus size={16} />
          空白场景
        </button>
        <button className="btn sm" onClick={importFile}>
          <FileUp size={16} />
          导入文件
        </button>
        <button className="btn sm" onClick={copy}>
          <Copy size={16} />
          当前项目另存为
        </button>
      </div>
      <h3>从模板开始</h3>
      <div className="lyg-presets">
        {presets.map((preset) => (
          <button key={preset.id} data-scene-template={preset.id} onClick={() => create(preset.build())}>
            <img src={covers[preset.id]} alt="" loading="lazy" />
            <strong>{preset.name}</strong>
            <small>{preset.category}</small>
          </button>
        ))}
      </div>
      <h3>
        本机作品 <small>{cards.length}</small>
      </h3>
      <div className="lyg-local-list">
        {cards.map((card) => (
          <div key={card.id}>
            <button onClick={() => open(card.id)}>
              {card.cover ? (
                <img src={card.cover} alt="" />
              ) : (
                <span>
                  <Boxes size={20} />
                </span>
              )}
              <div>
                <strong>{card.title}</strong>
                <small>
                  {card.count} 个图层 · {stamp(card.updated)}
                  {card.id === current ? ' · 当前' : ''}
                </small>
              </div>
            </button>
            <IconButton
              size={15}
              label={'移除 ' + card.title}
              icon={Trash2}
              disabled={card.id === current}
              onClick={() => remove(card)}
            />
          </div>
        ))}
      </div>
      {!cards.length && <p className="lyg-note">编辑后会自动保存到当前账号的本机工坊。</p>}
      {failed && (
        <p role="alert" className="lyg-error">
          {failed}
        </p>
      )}
      {deleting && (
        <Confirm
          danger
          title="移除作品"
          action="移除"
          close={() => remove(undefined)}
          confirm={async () => {
            await removeScene(scope, deleting.id)
            setCards((rows) => rows.filter((row) => row.id !== deleting.id))
          }}
        >
          将从本机移除《{deleting.title}》及内嵌模型，不能撤销。
        </Confirm>
      )}
    </Modal>
  )
}

async function canvasBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const image = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('图片编码失败。'))), 'image/png'),
  )
  return new Uint8Array(await image.arrayBuffer())
}

export function ExportMenu({
  editor,
  stage,
  save,
  close,
}: Pick<InspectorProps, 'editor' | 'stage'> & { save: SaveFile; close: () => void }) {
  const [busy, working] = useState('')
  const [failed, warn] = useState('')
  const [transparent, select] = useState(false)
  const { scene } = editor
  async function write(kind: 'glb' | 'obj' | 'png' | 'json') {
    if (busy) return
    warn('')
    working(kind)
    try {
      const title = safeTitle(scene.title)
      if (kind === 'json') {
        await save(
          title + '.ly3d.json',
          'application/json',
          new TextEncoder().encode(JSON.stringify(scene)),
        )
      } else if (kind === 'png') {
        if (!stage.current) throw new Error('请等待三维画布就绪。')
        const canvas = stage.current.capture(transparent)
        await save(title + '.png', 'image/png', await canvasBytes(canvas))
      } else {
        const bytes = await exportAsset(scene, editor.imports, kind)
        await save(
          title + (kind === 'obj' ? '.obj.zip' : '.glb'),
          kind === 'obj' ? 'application/zip' : 'model/gltf-binary',
          bytes,
        )
      }
      close()
    } catch (error) {
      warn(error instanceof Error ? error.message : '导出失败，请重试。')
    } finally {
      working('')
    }
  }
  return (
    <Modal
      title="导出作品"
      hint="GLB 和 OBJ 仅包含当前可见物体。项目文件还会保留隐藏图层、灯光、相机和编辑参数。"
      close={() => {
        if (!busy) close()
      }}
      extra="lyg-modal"
    >
      <div className="lyg-exports">
        {(
          [
            ['glb', 'GLB 模型', '保留层级、标准材质和内嵌纹理', Box],
            ['obj', 'OBJ + MTL', 'ZIP 压缩包，包含静态网格与基础材质，不含贴图', Triangle],
            ['png', 'PNG 效果图', '按当前取景导出，长边 2048 像素', ImageDown],
            ['json', '灵元项目', '可重新编辑的 .ly3d.json 文件', Braces],
          ] as const
        ).map(([id, label, note, Icon]) => (
          <button key={id} disabled={!!busy} data-export-scene={id} onClick={() => void write(id)}>
            <Icon size={22} />
            <div>
              <strong>{label}</strong>
              <small>{busy === id ? '正在导出…' : note}</small>
            </div>
            <Download size={16} />
          </button>
        ))}
      </div>
      <label className="lyg-toggle">
        PNG 使用透明背景
        <input type="checkbox" checked={transparent} onChange={(e) => select(e.target.checked)} />
      </label>
      {failed && (
        <p role="alert" className="lyg-error">
          {failed}
        </p>
      )}
    </Modal>
  )
}

const draftExample = JSON.stringify(
  {
    title: '几何小样',
    parts: [
      { name: '底座', kind: 'cylinder', size: [3, 0.25, 3], position: [0, 0.125, 0], color: '#526987' },
      {
        name: '晶石',
        kind: 'gem',
        size: [1.6, 1.6, 1.6],
        position: [0, 1.13, 0],
        rotation: [12, 20, 7],
        color: '#4dc5bc',
      },
    ],
  },
  null,
  2,
)

export function GenerateMenu({
  generate,
  create,
  close,
}: {
  generate: (input: string) => void
  create: (scene: SceneData) => void
  close: () => void
}) {
  const [manual, show] = useState(false)
  const [prompt, describe] = useState('')
  const [json, edit] = useState(draftExample)
  const [failed, warn] = useState('')
  function action() {
    try {
      if (manual) create(parseScene(json))
      else {
        generate(sceneGuide + '\n\n我的创作需求\n' + prompt.trim())
        close()
      }
    } catch (error) {
      warn(error instanceof Error ? error.message : '请检查场景参数。')
    }
  }
  return (
    <Modal
      title="创建三维场景"
      hint={
        manual ? '输入纯 JSON 结构，不会执行脚本。' : '在灵元对话中使用场景工具，创建前可以核对完整结构。'
      }
      extra="lyg-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={action} disabled={!(manual ? json : prompt).trim()}>
            {manual ? (
              <>
                <Plus size={15} />
                新建项目
              </>
            ) : (
              <>
                <Sparkles size={15} />
                交给灵元
              </>
            )}
          </button>
        </>
      }
    >
      <div className="lyg-quick-row">
        <button className={'btn sm ' + (!manual ? 'primary' : '')} onClick={() => show(false)}>
          描述需求
        </button>
        <button className={'btn sm ' + (manual ? 'primary' : '')} onClick={() => show(true)}>
          场景 JSON
        </button>
      </div>
      {manual ? (
        <textarea
          aria-label="场景 JSON"
          rows={12}
          spellCheck={false}
          value={json}
          onChange={(e) => edit(e.target.value)}
          className="lyg-json"
        />
      ) : (
        <textarea
          aria-label="场景描述"
          rows={5}
          value={prompt}
          onChange={(e) => describe(e.target.value)}
          placeholder="例如，设计一座薄荷色山间车站，带候车椅、时钟和玻璃雨棚。"
        />
      )}
      {failed && (
        <p role="alert" className="lyg-error">
          {failed}
        </p>
      )}
    </Modal>
  )
}
