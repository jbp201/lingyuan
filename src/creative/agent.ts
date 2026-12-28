import type { Tool, ToolContext } from '../engine/contracts'
import { parseScene } from './parse'
import { shapes, type SceneData } from './scene'
import { MAX_CLIPS, MAX_FRAMES } from './motion'

export type { CreativeRequest, CreativeProps, SceneData } from './scene'

const vec = { type: 'array', minItems: 3, maxItems: 3, items: { type: 'number' } }
const text = { type: 'string', maxLength: 100 }
const fraction = { type: 'number', minimum: 0, maximum: 1 }
const keys = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['frame'],
    additionalProperties: false,
    properties: { frame: { type: 'integer' }, offset: vec, rotation: vec, scale: vec },
  },
}
const tracks = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['part', 'keys'],
    additionalProperties: false,
    properties: { part: text, easing: { type: 'string', enum: ['linear', 'smooth', 'step'] }, keys },
  },
}

export const sceneGuide = [
  '使用 create_scene 创建可编辑的灵元三维场景。若没有此工具，返回一个 JSON 代码块，包含 title 和 parts。',
  '右手坐标系，Y 向上，位置与旋转相对于 parent 指定的 group。旋转使用 XYZ 欧拉角，单位度。size 是宽、高、深，物体原点在几何体中心。圆柱、圆锥和胶囊默认沿 Y 轴，圆环位于 XY 平面。',
  '每个 part 使用唯一 id、name、kind、position、size 和 color，可用 rotation、scale、parent、roughness、metalness、opacity、glow、sides、top、radius。坐标均为三个数字，颜色为 #RRGGBB。圆柱 top 控制上底与下底的半径比例。radius 为圆角或环管占整宽的比例，建议 0.04 至 0.2。',
  '可用 group 分组，以及 ' +
    Object.entries(shapes)
      .map(([key, name]) => key + '（' + name + '）')
      .join('、') +
    '。gem 的 sides 取 0 到 3，其余 3 到 64。',
  '请按结构分组，给出可辨认的细节和协调的材料。把整体置于原点周围，底面放在 Y=0。',
  'lathe 车削体的 profile 为 2 至 24 个 [半径比例,高度比例]，半径 0.01 至 1，高度从 0 递增到 1。pipe 的 path 为 2 至 24 个 [-1,1] 范围内的三维控制点，坐标乘 size 的一半，radius 是管道半径（本地单位）。二者都可省略曲线使用默认造型。',
  '原创动画可选。animations 数组每项含 name、frames、loop、tracks。每层一轨，part 指向图层 id。keys 中 frame 从0递增至 frames，每秒30帧。offset、rotation、scale 为相对基础姿态的位移、角度增量和缩放倍率。',
].join('\n')

function proposal(args: Record<string, unknown>) {
  const scene = parseScene(args)
  if (!scene.parts.some((p) => p.kind !== 'group' && !p.hidden)) throw new Error('需要至少一个可见几何体。')
  return scene
}

export function createSceneTool(
  scope: string,
  onCreated?: (item: { id: string; title: string }) => void,
): Tool {
  return {
    name: 'create_scene',
    risk: 'write',
    description: '在当前账号的本机创作工坊新建可编辑的 3D 原型。' + sceneGuide,
    parameters: {
      type: 'object',
      required: ['title', 'parts'],
      additionalProperties: false,
      properties: {
        title: text,
        animations: {
          type: 'array',
          maxItems: MAX_CLIPS,
          items: {
            type: 'object',
            required: ['name', 'frames', 'tracks'],
            additionalProperties: false,
            properties: {
              name: { type: 'string', maxLength: 60 },
              frames: { type: 'integer', minimum: 1, maximum: MAX_FRAMES },
              loop: { type: 'boolean' },
              tracks,
            },
          },
        },
        parts: {
          type: 'array',
          minItems: 1,
          maxItems: 250,
          items: {
            type: 'object',
            required: ['kind', 'name'],
            additionalProperties: false,
            properties: {
              name: text,
              id: text,
              parent: text,
              kind: { type: 'string', enum: [...Object.keys(shapes), 'group'] },
              position: vec,
              rotation: vec,
              scale: vec,
              size: vec,
              color: { type: 'string' },
              roughness: fraction,
              metalness: fraction,
              opacity: fraction,
              flat: { type: 'boolean' },
              glow: { type: 'number', minimum: 0, maximum: 8 },
              sides: { type: 'integer', minimum: 0, maximum: 64 },
              radius: { type: 'number', minimum: 0, maximum: 0.5 },
              top: { type: 'number', minimum: 0, maximum: 3 },
              profile: {
                type: 'array',
                minItems: 2,
                maxItems: 24,
                items: { type: 'array', minItems: 2, maxItems: 2, items: fraction },
              },
              path: { type: 'array', minItems: 2, maxItems: 24, items: vec },
            },
          },
        },
        lighting: {
          type: 'object',
          properties: {
            background: text,
            sun: text,
            power: { type: 'number' },
            ambient: { type: 'number' },
            azimuth: { type: 'number' },
            elevation: { type: 'number' },
          },
        },
      },
    },
    async prepare(args) {
      const scene = proposal(args)
      const objects = scene.parts.filter((p) => p.kind !== 'group').length
      return {
        summary:
          '创建三维场景《' +
          scene.title +
          '》 · ' +
          objects +
          ' 个几何体' +
          (scene.animations?.length ? ' · ' + scene.animations.length + ' 个动作' : ''),
        detail: JSON.stringify(args, null, 2),
        prepared: scene,
      }
    },
    async execute(_args, ctx: ToolContext) {
      const { saveScene, newScene } = await import('./library')
      ctx.signal.throwIfAborted()
      const scene = ctx.prepared as SceneData
      if (!scene || scene.format !== 'lingyuan.scene') throw new Error('模型预览已过期，需重新审阅。')
      const card = await saveScene(scope, newScene(scene))
      onCreated?.({ id: card.id, title: card.title })
      return {
        text: '已将《' + card.title + '》保存到本机创作工坊，可继续选取部件、调整材质或导出。',
        reference: 'creative:' + card.id,
      }
    },
  }
}
