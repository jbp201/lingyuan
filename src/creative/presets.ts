import { between } from './geometry'
import { emptyScene, part, type SceneData, type Part, type Vec3, type Shape } from './scene'

class Assembly {
  readonly scene: SceneData
  constructor(title: string, camera: Vec3, focus: Vec3, background: string) {
    this.scene = emptyScene(title)
    this.scene.camera = { position: camera, target: focus, fov: 32, orthographic: false }
    this.scene.lighting.background = background
  }
  folder(name: string, position: Vec3 = [0, 0, 0], parent?: string) {
    const item = part('group', { name, position, parent })
    this.scene.parts.push(item)
    return item.id
  }
  solid(
    parent: string,
    kind: Shape,
    name: string,
    position: Vec3,
    size: Vec3,
    color: string,
    props: Partial<Part> = {},
  ) {
    const item = part(kind, { parent, name, position, size, color, ...props })
    this.scene.parts.push(item)
    return item
  }
  tube(
    parent: string,
    name: string,
    from: Vec3,
    to: Vec3,
    width: number,
    color: string,
    props: Partial<Part> = {},
  ) {
    const { position, rotation, size } = between(from, to, width)
    return this.solid(parent, 'cylinder', name, position, size, color, { rotation, sides: 12, ...props })
  }
  pine(parent: string, position: Vec3, n: number) {
    const tree = this.folder('山松', position, parent)
    this.solid(tree, 'cylinder', '树干', [0, 0.22 * n, 0], [0.11 * n, 0.45 * n, 0.11 * n], '#805641', {
      sides: 7,
    })
    for (let i = 0; i < 3; i++) {
      const w = (0.76 - i * 0.16) * n
      this.solid(
        tree,
        'cone',
        '针叶冠层',
        [0, (0.55 + i * 0.255) * n, 0],
        [w, (0.72 - i * 0.08) * n, w],
        ['#12665e', '#188276', '#46a686'][i],
        { sides: 7, rotation: [0, i * 31, 0], flat: true },
      )
    }
  }
}

function headland() {
  const a = new Assembly('星湾观测站', [7.2, 6.4, 10.6], [0, 1.58, 0], '#d4e6f1')
  const sea = a.folder('环礁与海湾')
  const stone = a.folder('岬角岩层', [-0.23, 0, -0.06])
  const plants = a.folder('沿岸植被')
  const tower = a.folder('观测塔', [-0.52, 1.14, -0.19])
  const walk = a.folder('木栈桥')
  const snowy = '#f7f1da',
    ink = '#233653',
    blue = '#306198',
    brass = '#e9a341'
  a.solid(sea, 'cylinder', '深海基座', [0, 0.2, 0], [6.05, 0.52, 5.62], '#1c556b', {
    top: 1.14,
    sides: 14,
    flat: true,
  })
  a.solid(sea, 'cylinder', '浅滩', [0, 0.49, 0], [6.16, 0.15, 5.73], '#37b5bf', {
    top: 1.035,
    sides: 14,
    flat: true,
    roughness: 0.27,
  })
  a.solid(stone, 'cylinder', '玄武岩壁', [0, 0.78, 0], [4.78, 0.65, 4.3], '#586277', {
    top: 1.13,
    sides: 10,
    flat: true,
  })
  a.solid(stone, 'cylinder', '覆草台地', [0, 1.08, 0], [4.91, 0.16, 4.36], '#8cbb72', {
    top: 0.99,
    sides: 10,
    flat: true,
  })
  for (let i = 0; i < 14; i++) {
    const angle = (i * Math.PI) / 7 + 0.15
    const x = Math.cos(angle),
      z = Math.sin(angle)
    if (z > 0 && Math.abs(x) < 0.3) continue
    const radius = 0.36 + 0.13 * Math.sin(i * 13)
    a.solid(
      stone,
      'gem',
      '风化岩',
      [x * 2.34, 0.71, z * 2.06],
      [radius * 1.75, 0.58 + radius * 0.58, radius * 1.7],
      ['#666a80', '#909395', '#475b70'][i % 3],
      { rotation: [8, i * 29, 22], flat: true },
    )
  }
  for (const [x, z, w] of [
    [1.78, 1.68, 0.51],
    [1.92, 1.52, 0.25],
    [-1.35, 2.2, 0.38],
    [0.57, 2.54, 0.26],
    [2.52, 0.7, 0.34],
    [-2.45, 1.17, 0.34],
  ]) {
    a.solid(sea, 'rounded', '细浪', [x, 0.575, z], [w, 0.021, 0.047], '#c4fbeb', { radius: 0.45 })
  }
  a.solid(tower, 'cylinder', '裙楼', [0, 0.12, 0], [2.48, 0.24, 2.48], ink, { sides: 20 })
  a.solid(tower, 'cylinder', '象牙墙', [0, 0.69, 0], [2.23, 1.04, 2.23], snowy, { sides: 20, top: 0.89 })
  a.solid(tower, 'cylinder', '环形走廊', [0, 1.18, 0], [2.45, 0.12, 2.45], brass, { sides: 20 })
  a.solid(tower, 'cylinder', '观景玻璃', [0, 1.44, 0], [2.03, 0.46, 2.03], '#195573', {
    sides: 20,
    roughness: 0.16,
    metalness: 0.38,
  })
  a.solid(tower, 'cylinder', '穹顶下缘', [0, 1.7, 0], [2.22, 0.15, 2.22], snowy, { sides: 28 })
  for (let i = 0; i < 16; i++) {
    const u = (i * Math.PI) / 8
    a.solid(tower, 'box', '窗框', [Math.sin(u), 1.43, Math.cos(u)], [0.06, 0.48, 0.1], snowy, {
      rotation: [0, (u * 180) / Math.PI, 0],
    })
    if (i % 2 === 0 && i !== 0)
      a.solid(
        tower,
        'rounded',
        '舷窗',
        [Math.sin(u) * 1.053, 0.73, Math.cos(u) * 1.053],
        [0.28, 0.4, 0.09],
        ink,
        { radius: 0.36, rotation: [-6, (u * 180) / Math.PI, 0] },
      )
  }
  a.solid(tower, 'rounded', '主入口', [0, 0.58, 1.073], [0.49, 0.85, 0.13], ink, { radius: 0.28 })
  a.solid(tower, 'box', '门灯', [0, 0.87, 1.144], [0.25, 0.06, 0.04], '#ffc354', { glow: 0.85 })
  a.solid(tower, 'dome', '天文穹顶', [0, 2.24, 0], [2.16, 0.99, 2.16], blue, {
    sides: 32,
    metalness: 0.27,
    roughness: 0.33,
  })
  a.solid(tower, 'dome', '天窗中缝', [0, 2.26, 0], [2.22, 1.015, 0.47], ink, { sides: 24 })
  for (const z of [-0.25, 0.25]) {
    a.solid(tower, 'dome', '金属导轨', [0, 2.25, z], [2.14, 0.99, 0.073], '#86b7dc', { metalness: 0.62 })
  }
  a.tube(tower, '望远镜座', [0.43, 2.02, 0], [1.04, 2.57, 0], 0.61, ink)
  a.tube(tower, '光学镜筒', [0.82, 2.37, 0], [1.61, 3.07, 0], 0.45, snowy, { metalness: 0.3 })
  a.tube(tower, '物镜遮光罩', [1.44, 2.92, 0], [1.72, 3.17, 0], 0.56, brass, { metalness: 0.55 })
  a.tube(tower, '反光镜片', [1.7, 3.15, 0], [1.744, 3.19, 0], 0.435, '#286684', {
    roughness: 0.09,
    metalness: 0.5,
  })
  for (let n = 0; n < 9; n++) {
    const y = 1.34 - Math.min(5, n) * 0.03 - Math.max(n - 5, 0) * 0.125,
      z = 1.02 + n * 0.2025
    a.solid(
      walk,
      'box',
      '台阶 ' + (n + 1),
      [-0.52, y, z],
      [0.93, 0.11, 0.21],
      n % 2 ? '#ce8849' : '#dfa45b',
    )
    if (n % 3 === 0 || n === 8)
      for (const x of [-1, -0.04]) a.tube(walk, '木桩', [x, 0.48, z], [x, y + 0.25, z], 0.089, '#935432')
  }
  for (const x of [-1, -0.04]) {
    a.tube(walk, '扶手', [x, 1.59, 1.02], [x, 1.44, 2.035], 0.067, snowy)
    a.tube(walk, '扶手', [x, 1.44, 2.035], [x, 1.065, 2.64], 0.067, snowy)
    a.tube(walk, '转角立柱', [x, 0.77, 2.035], [x, 1.44, 2.035], 0.083, '#935432')
  }
  const flag = a.folder('气象站', [1.31, 1.16, -0.52])
  a.solid(flag, 'box', '仪表箱', [0, 0.22, 0], [0.7, 0.44, 0.72], snowy)
  a.solid(flag, 'box', '机柜顶盖', [0, 0.47, 0], [0.77, 0.07, 0.8], ink)
  a.tube(flag, '指示杆', [0, 0.47, 0], [0, 2.08, 0], 0.059, brass)
  a.solid(flag, 'sphere', '航标灯', [0, 2.07, 0], [0.119, 0.119, 0.119], '#ef5332', { glow: 0.8 })
  a.tube(flag, '风向袋', [0, 1.86, 0], [0.72, 1.79, 0], 0.245, '#f45733', { top: 0.5 })
  a.tube(flag, '风向袋白环', [0.15, 1.845, 0], [0.265, 1.834, 0], 0.225, snowy, { top: 0.9 })
  const grove: Vec3[] = [
    [-1.83, 0.56, 0.92],
    [-1.75, 1.05, 0.57],
    [-1.93, -0.9, 1.15],
    [-1.3, -1.35, 0.71],
    [0.34, -1.47, 0.9],
    [1.29, 0.58, 0.77],
    [0.81, 1.33, 0.47],
  ]
  for (const [x, z, n] of grove) a.pine(plants, [x, 1.14, z], n)
  for (let i = 0; i < 10; i++) {
    a.solid(
      plants,
      'gem',
      '海岸灌木',
      [0.4 + 0.87 * Math.sin(i * 0.37), 1.24, 1.2 + 0.4 * Math.cos(i * 0.37)],
      [0.21, 0.26, 0.22],
      i % 3 ? '#51945b' : '#e99b38',
    )
  }
  return a.scene
}

function gallery() {
  const a = new Assembly('折光美术馆', [8.8, 7.3, 11.6], [0, 1.08, 0], '#e8e2dc')
  const base = a.folder('静水庭院')
  const structure = a.folder('混凝土构架')
  const screen = a.folder('木百叶廊')
  const trees = a.folder('中庭绿岛')
  const white = '#efe6d5',
    stone = '#cbbba8',
    window = '#375965',
    wood = '#a45632'
  a.solid(base, 'box', '悬挑底台', [0, -0.11, 0], [6.8, 0.22, 5.4], stone)
  a.solid(base, 'box', '浅水池', [0.82, 0.025, 1.55], [4, 0.05, 1.78], '#52bbb9', {
    metalness: 0.22,
    roughness: 0.13,
  })
  a.solid(base, 'box', '主入口地坪', [-2.2, 0.08, 0.4], [2.35, 0.16, 4.32], white)
  for (let i = 0; i < 6; i++)
    a.solid(base, 'box', '石阶 ' + (i + 1), [i * 0.55 - 1.08, 0.1, 1.68], [0.41, 0.11, 0.74], white)
  a.solid(structure, 'box', '展厅玻璃', [0.22, 0.89, -0.77], [4.95, 1.63, 2.18], window, {
    roughness: 0.08,
    metalness: 0.54,
  })
  a.solid(structure, 'box', '地板', [0.3, 0.12, -0.75], [5.5, 0.24, 2.83], white)
  a.solid(structure, 'box', '背墙', [-0.2, 1.37, -2.05], [5.7, 2.7, 0.3], white)
  a.solid(structure, 'box', '展厅挑檐', [0.11, 1.78, -0.63], [5.18, 0.21, 3.24], white)
  for (let i = 0; i < 9; i++)
    a.solid(structure, 'box', '幕墙龙骨', [-2 + i * 0.565, 0.93, 0.367], [0.035, 1.59, 0.08], '#263841')
  for (let i = 0; i < 3; i++)
    a.solid(structure, 'arch', '拱廊 ' + (i + 1), [0.08 + i * 1.15, 1.03, 0.63], [1.15, 1.6, 0.22], white, {
      radius: 0.11,
    })
  a.solid(structure, 'box', '二层画廊', [-0.59, 2.43, -1.18], [3.94, 1.22, 1.57], white)
  a.solid(structure, 'box', '露台', [-0.53, 3.08, -1.02], [4.27, 0.14, 2], stone)
  a.solid(structure, 'box', '狭长窗', [-0.82, 2.5, -0.375], [3.27, 0.77, 0.09], window)
  for (let i = 0; i < 18; i++)
    a.solid(screen, 'box', '遮阳木格栅', [-2.23 + i * 0.137, 2.51, -0.18], [0.055, 1.25, 0.23], wood, {
      rotation: [0, 22, 0],
    })
  for (let i = 0; i < 12; i++)
    a.solid(
      structure,
      'box',
      '通往露台的台阶',
      [2.93, (i + 1) * 0.078, 1.31 - i * 0.208],
      [0.78, (i + 1) * 0.156, 0.21],
      stone,
    )
  a.tube(structure, '台阶扶手', [3.27, 0.58, 1.28], [3.27, 2.3, -1.0], 0.035, window)
  for (let i = 0; i < 12; i += 2)
    a.tube(
      structure,
      '栏杆',
      [3.27, (i + 1) * 0.154, 1.31 - i * 0.208],
      [3.27, (i + 1) * 0.154 + 0.43, 1.31 - i * 0.208],
      0.028,
      window,
    )
  a.solid(structure, 'box', '上层平台', [2.05, 1.795, -1.42], [2.54, 0.16, 0.65], white)
  a.solid(structure, 'cylinder', '圆形采光井', [-1.25, 3.24, -1.12], [1, 0.22, 1], '#a95e3c', { sides: 40 })
  a.solid(structure, 'cylinder', '天光玻璃', [-1.25, 3.355, -1.12], [0.81, 0.02, 0.81], window, {
    sides: 40,
  })
  a.solid(trees, 'cylinder', '圆形种植池', [-2.16, 0.235, 1.45], [1.14, 0.22, 1.14], stone)
  a.solid(trees, 'cylinder', '苔藓', [-2.16, 0.36, 1.45], [0.98, 0.05, 0.98], '#7d945d')
  a.tube(trees, '枝干', [-2.16, 0.31, 1.45], [-2.27, 1.31, 1.4], 0.12, wood, { top: 0.68 })
  a.tube(trees, '枝干', [-2.18, 0.75, 1.44], [-1.86, 1.23, 1.33], 0.09, wood)
  for (const [x, y, z, r] of [
    [-2.3, 1.83, 1.49, 0.86],
    [-2.56, 1.37, 1.52, 0.63],
    [-1.92, 1.42, 1.34, 0.84],
  ]) {
    a.solid(trees, 'gem', '橄榄树冠', [x, y, z], [r, r * 0.9, r], '#7e9d5c', { sides: 1 })
  }
  a.scene.lighting.azimuth = 58
  return a.scene
}

function radio() {
  const a = new Assembly('海风收音机', [5.6, 4.75, 9.3], [0, 1.36, 0], '#e9dcd5')
  const body = a.folder('机身')
  const speaker = a.folder('扬声器', [-0.79, 1.22, 0.655])
  const keys = a.folder('调频面板', [1.07, 0, 0.68])
  const trim = a.folder('提手与天线')
  const ivory = '#f5ecd4',
    mint = '#67aeb1',
    metal = '#cbcdca',
    navy = '#1e3640',
    gold = '#f39a51'
  a.solid(body, 'cylinder', '展示盘', [0, 0.08, 0], [5.85, 0.16, 5.85], ivory, { sides: 56 })
  a.solid(body, 'rounded', '外壳', [0, 1.27, 0], [4, 2.02, 1.27], mint, { radius: 0.21, roughness: 0.42 })
  for (const x of [-1.36, 1.36])
    a.solid(body, 'rounded', '橡胶脚垫', [x, 0.25, 0], [0.55, 0.22, 0.74], navy)
  a.solid(speaker, 'cylinder', '外圈', [0, 0, 0], [1.68, 0.155, 1.68], ivory, {
    rotation: [90, 0, 0],
    sides: 52,
  })
  a.solid(speaker, 'cylinder', '音腔', [0, 0, 0.082], [1.5, 0.046, 1.5], navy, {
    rotation: [90, 0, 0],
    sides: 52,
  })
  for (let i = -8; i <= 8; i++) {
    const y = i * 0.084
    a.solid(
      speaker,
      'rounded',
      '格栅片',
      [0, y, 0.122],
      [2 * Math.sqrt(0.735 ** 2 - y * y), 0.047, 0.067],
      ivory,
      { radius: 0.45 },
    )
  }
  a.solid(speaker, 'torus', '金属嵌线', [0, 0, 0.091], [1.55, 1.55, 0.057], metal, {
    metalness: 0.85,
    roughness: 0.26,
    radius: 0.018,
    sides: 60,
  })
  a.solid(keys, 'rounded', '刻度框', [0, 1.71, 0], [1.32, 0.51, 0.16], ivory, { radius: 0.26 })
  a.solid(keys, 'rounded', '刻度玻璃', [0, 1.72, 0.09], [1.18, 0.39, 0.045], navy)
  for (let i = 0; i < 23; i++)
    a.solid(
      keys,
      'box',
      '刻度',
      [-0.51 + i * 0.046, 1.77, 0.12],
      [0.012, i % 5 ? 0.07 : 0.14, 0.015],
      ivory,
    )
  a.solid(keys, 'box', '指针', [0.14, 1.7, 0.135], [0.029, 0.31, 0.019], gold, { glow: 0.35 })
  for (const x of [-0.36, 0.36]) {
    a.solid(keys, 'cylinder', '调节旋钮', [x, 0.89, 0.05], [0.53, 0.26, 0.53], ivory, {
      rotation: [90, 0, 0],
      sides: 40,
    })
    a.solid(keys, 'cylinder', '金属盖', [x, 0.89, 0.187], [0.43, 0.02, 0.43], gold, {
      rotation: [90, 0, 0],
      sides: 40,
      metalness: 0.38,
    })
    a.solid(keys, 'rounded', '定位线', [x + 0.045, 1.02, 0.202], [0.029, 0.13, 0.012], navy, {
      rotation: [0, 0, -21],
    })
  }
  for (const x of [-1.32, 1.32]) {
    a.solid(trim, 'rounded', '提手支架', [x, 2.47, 0], [0.17, 0.53, 0.23], metal, { metalness: 0.85 })
    a.solid(trim, 'cylinder', '紧固件', [x, 2.37, 0.125], [0.095, 0.03, 0.095], navy, {
      rotation: [90, 0, 0],
    })
  }
  a.solid(trim, 'rounded', '皮质握把', [0, 2.78, 0], [2.88, 0.22, 0.35], navy, { radius: 0.44 })
  a.tube(trim, '天线', [1.62, 2.18, -0.36], [2.36, 3.81, -0.36], 0.057, metal, { metalness: 0.93 })
  a.solid(trim, 'sphere', '天线帽', [2.36, 3.81, -0.36], [0.12, 0.12, 0.12], gold)
  a.scene.lighting.power = 2.6
  a.scene.lighting.elevation = 58
  return a.scene
}

function helix() {
  const a = new Assembly('螺旋阶梯 · 几何教具', [5.9, 4.65, 9.1], [0, 2.14, 0], '#dfe7f5')
  const stand = a.folder('展示底座')
  const spiral = a.folder('双螺旋')
  a.solid(stand, 'cylinder', '底盘', [0, 0.1, 0], [3.2, 0.2, 3.2], '#283542', { sides: 60 })
  a.solid(stand, 'cylinder', '展示面', [0, 0.24, 0], [3.03, 0.08, 3.03], '#dee9ef', { sides: 60 })
  a.solid(stand, 'cylinder', '中心立柱', [0, 2.17, 0], [0.1, 3.8, 0.1], '#bcced7', { metalness: 0.74 })
  function point(i: number, j: number): Vec3 {
    const theta = i * 0.46 + j * Math.PI
    return [0.97 * Math.cos(theta), 0.44 + 0.218 * i, 0.97 * Math.sin(theta)]
  }
  for (let i = 0; i <= 18; i++) {
    const turn = a.folder('截面 ' + (i + 1), [0, 0, 0], spiral)
    for (let j = 0; j < 2; j++) {
      const p = point(i, j)
      const color = j ? '#2a75a0' : '#ef8056'
      a.solid(turn, 'sphere', '端点', p, [0.23, 0.23, 0.23], color, { sides: 14 })
      if (i) a.tube(turn, '轨迹', point(i - 1, j), p, 0.105, color)
      a.tube(turn, '半径', p, [0, p[1], 0], 0.075, j ? '#61bbb7' : '#ffc87b')
    }
  }
  return a.scene
}

export const presets = [
  { id: 'headland', name: '星湾观测站', category: '低模场景', build: headland },
  { id: 'gallery', name: '折光美术馆', category: '空间建筑', build: gallery },
  { id: 'radio', name: '海风收音机', category: '产品原型', build: radio },
  { id: 'helix', name: '螺旋阶梯', category: '几何教具', build: helix },
] as const
