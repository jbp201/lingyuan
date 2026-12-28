import { useEffect, useState } from 'react'
import { Boxes, Copy, FileUp, Plus, Sparkles, Trash2 } from 'lucide-react'
import { Confirm, IconButton, Modal } from '../ui/primitives'
import { sceneGuide } from './agent'
import { listScenes, removeScene, type SceneCard } from './library'
import { catalog } from './presets'
import { emptyScene, type SceneData } from './scene'
import { parseScene } from './parse'
import { covers } from './covers'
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
        {catalog.map((preset) => (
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
                  {card.count} 个图层{card.actions ? ' · ' + card.actions + ' 个动作' : ''} ·{' '}
                  {stamp(card.updated)}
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

export { ExportMenu } from './Delivery'

const draftExample = JSON.stringify(
  {
    title: '几何小样',
    parts: [
      { name: '底座', kind: 'cylinder', size: [3, 0.25, 3], position: [0, 0.125, 0], color: '#526987' },
      {
        id: 'crystal',
        name: '晶石',
        kind: 'gem',
        size: [1.6, 1.6, 1.6],
        position: [0, 1.13, 0],
        rotation: [12, 20, 7],
        color: '#4dc5bc',
      },
    ],
    animations: [
      {
        name: '晶石巡转',
        frames: 120,
        loop: true,
        tracks: [
          {
            part: 'crystal',
            easing: 'linear',
            keys: [{ frame: 0 }, { frame: 120, rotation: [0, 360, 0] }],
          },
        ],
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
        manual
          ? '输入场景 JSON，不会执行脚本。示例含转动轨道，创建后点「动画」预览。'
          : '在灵元对话中使用场景工具，创建前可以核对完整结构。'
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
