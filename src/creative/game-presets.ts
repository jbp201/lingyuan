import { Assembly } from './assembly'
import { cargo, drone, lamp } from './field-kit'
import type { SceneData, Vec3 } from './scene'

const tau = Math.PI * 2
const metal = '#30475b',
  brass = '#e2ac56',
  white = '#fff0d5',
  red = '#cb482f',
  wood = '#a86947'

function mount(a: Assembly, scene: SceneData, position: Vec3, scale: number, heading: number) {
  const id = a.folder(scene.title, position, undefined, {
    scale: [scale, scale, scale],
    rotation: [0, heading, 0],
  })
  for (const piece of scene.parts) a.scene.parts.push({ ...piece, parent: piece.parent ?? id })
  if (scene.animations?.length)
    a.scene.animations = [
      ...(a.scene.animations ?? []),
      ...scene.animations.map((clip) => ({ ...clip, name: scene.title + ' · ' + clip.name })),
    ]
}

function landing(a: Assembly) {
  const island = a.folder('01 · 浮岩')
  a.solid(island, 'lathe', '风蚀岩台', [0, 0.72, 0], [6.24, 1.44, 5.46], '#736274', {
    profile: [
      [0.28, 0],
      [0.63, 0.24],
      [0.92, 0.56],
      [1, 0.78],
      [0.98, 1],
    ],
    flat: true,
    sides: 10,
  })
  a.solid(island, 'cylinder', '苔土', [0, 1.46, 0], [6.26, 0.21, 5.53], '#75a971', {
    sides: 10,
    flat: true,
    top: 0.965,
  })
  for (let i = 0; i < 13; i++) {
    const angle = (i * tau) / 13
    const w = 0.75 + 0.37 * Math.sin(i * 4.3)
    a.solid(
      island,
      'gem',
      '碎岩',
      [Math.sin(angle) * 2.55, 0.93, Math.cos(angle) * 2.31],
      [w, 0.92, w * 0.88],
      ['#6c6574', '#8d7681', '#514f67'][i % 3],
      { rotation: [i * 17, 18 + i * 9, -17] },
    )
  }

  const dock = a.folder('02 · 停泊栈台')
  for (const side of [-1, 1]) {
    a.solid(dock, 'box', '主梁', [0.86 * side, 1.434, 2.48], [0.19, 0.25, 3.11], metal)
    a.tube(dock, '斜撑', [0.86 * side, 0.72, 2.04], [0.86 * side, 1.36, 3.67], 0.18, wood, { sides: 6 })
    for (let i = 0; i < 3; i++) {
      const z = 1.61 + i * 1.08
      a.solid(dock, 'cylinder', '缆桩', [1.08 * side, 1.88, z], [0.154, 0.78, 0.154], metal, { sides: 8 })
      a.solid(dock, 'cylinder', '缆桩帽', [1.08 * side, 2.27, z], [0.23, 0.119, 0.23], brass, { sides: 8 })
      if (i < 2)
        a.solid(dock, 'pipe', '悬链', [1.08 * side, 2.095, z + 0.54], [0.04, 0.18, 1.08], white, {
          sides: 6,
          radius: 0.026,
          path: [
            [0, 1, -1],
            [0, -0.46, -0.54],
            [0, -1, 0],
            [0, -0.46, 0.54],
            [0, 1, 1],
          ],
        })
    }
  }
  for (let i = 0; i < 11; i++)
    a.solid(
      dock,
      'box',
      '栈板 ' + (i + 1),
      [0, 1.605, 0.897 + i * 0.297],
      [2.34, 0.13, 0.274],
      ['#c88854', '#bb7550', '#d39c65'][i % 3],
    )
  for (let i = 0; i < 2; i++) {
    const s = i ? -1 : 1
    a.solid(dock, 'box', '起降指示', [s * 0.23, 1.679, 2.91], [0.55, 0.015, 0.108], white, {
      rotation: [0, s * 32, 0],
    })
  }
  const platform = a.folder('03 · 停泊升降盘')
  for (const [i, color] of [metal, brass, '#526470'].entries())
    a.solid(
      platform,
      'cylinder',
      '升降圆盘',
      [0, 1.57 + i * 0.084, -0.59],
      [3.32 - 0.15 * i, 0.1, 3.32 - 0.15 * i],
      color,
      { flat: true, sides: 12 },
    )
  a.solid(platform, 'torus', '引导灯圈', [0, 1.79, -0.59], [2.62, 2.62, 0.034], '#93fae0', {
    sides: 24,
    radius: 0.018,
    rotation: [90, 0, 0],
    glow: 0.38,
  })
  for (const s of [-1, 1])
    a.solid(platform, 'box', '定位线', [s * 0.35, 1.8, -0.59], [0.105, 0.022, 1.37], white)
  a.solid(platform, 'box', '定位线', [0, 1.802, -0.59], [0.61, 0.023, 0.098], white)
  for (const [x, z, h] of [
    [-2.1, 0.45, 1.45],
    [-2.13, -0.49, 1.1],
    [1.62, -1.28, 1.23],
    [1.05, -1.81, 0.94],
  ])
    a.pine(island, [x, 1.56, z], h)

  const mast = a.folder('04 · 风向标', [2.18, 1.56, 0.22])
  a.solid(mast, 'cylinder', '立杆', [0, 1.193, 0], [0.126, 2.38, 0.126], metal, { sides: 8, top: 0.62 })
  a.solid(mast, 'sphere', '杆头', [0, 2.416, 0], [0.199, 0.199, 0.199], brass, { sides: 8 })
  for (let i = 0; i < 5; i++) {
    const d = 0.34 - i * 0.041
    a.solid(
      mast,
      'cylinder',
      '风袋',
      [0.17 + i * 0.213, 2.061 - i * 0.048, 0],
      [d, 0.235, d],
      i % 2 ? white : red,
      { rotation: [0, 0, -103], top: 0.87, sides: 10, flat: true },
    )
  }
}

function airship(a: Assembly) {
  const ship = a.folder('05 · 巡游艇', [-0.32, 5.38, -0.71], undefined, { rotation: [0, -11, 0] })
  a.solid(ship, 'lathe', '飞艇气囊', [0, 0, 0], [2.13, 4.92, 2.27], '#e4a248', {
    rotation: [0, 0, -90],
    sides: 16,
    flat: true,
    profile: [
      [0.11, 0],
      [0.39, 0.063],
      [0.73, 0.18],
      [0.975, 0.39],
      [1, 0.56],
      [0.892, 0.744],
      [0.65, 0.878],
      [0.4, 0.953],
      [0.08, 1],
    ],
  })
  for (const [x, diameter] of [
    [-1.585, 1.649],
    [-0.62, 2.14],
    [0.54, 2.192],
    [1.41, 1.858],
  ]) {
    a.solid(ship, 'cylinder', '分舱束带', [x, 0, 0], [diameter, 0.104, diameter * 1.066], white, {
      rotation: [0, 0, -90],
      sides: 16,
      flat: true,
    })
  }
  const trim = a.folder('艇身饰带', [0, 0, 0], ship)
  for (const side of [-1, 1]) {
    a.solid(trim, 'pipe', '深蓝引线', [0, 0, 0], [4.68, 0.1, 2.34], metal, {
      sides: 7,
      radius: 0.036,
      path: [
        [-1, 0, 0.26 * side],
        [-0.7, 0, 0.73 * side],
        [-0.22, 0, 0.98 * side],
        [0.1, 0, side],
        [0.59, 0, 0.867 * side],
        [0.83, 0, 0.615 * side],
        [1, 0, 0.28 * side],
      ],
    })
    a.solid(trim, 'cylinder', '侧徽底盘', [0, 0, side * 1.125], [0.827, 0.11, 0.827], metal, {
      rotation: [90, 0, 0],
      sides: 16,
    })
    a.solid(trim, 'torus', '风向标环', [0, 0, side * 1.177], [0.739, 0.739, 0.089], brass, {
      radius: 0.059,
      sides: 16,
    })
    a.solid(trim, 'gem', '北辰标记', [0, 0, side * 1.227], [0.276, 0.604, 0.091], '#abfff0', {
      rotation: [0, 0, -29],
      glow: 0.55,
    })
    a.solid(trim, 'wedge', '尾翼', [-2.13, side * 0.53, 0], [1.28, 1, 0.117], red, {
      rotation: [0, 0, side < 0 ? 180 : 0],
    })
  }
  a.solid(ship, 'cylinder', '尾舵座', [-2.461, 0, 0], [0.513, 0.245, 0.513], metal, {
    rotation: [0, 0, 90],
    sides: 12,
  })
  a.solid(ship, 'cylinder', '首帽', [2.428, 0, 0], [0.438, 0.288, 0.438], red, {
    rotation: [0, 0, -90],
    sides: 12,
    top: 0.49,
  })
  const cabin = a.folder('悬挂座舱', [0, -1.674, 0], ship)
  a.solid(cabin, 'rounded', '吊舱', [0, 0, 0], [1.95, 0.558, 0.86], red, { radius: 0.34 })
  a.solid(cabin, 'rounded', '压舷', [0, 0.226, 0], [2.04, 0.142, 0.893], metal, { radius: 0.25 })
  for (const side of [-1, 1]) {
    for (const x of [-0.65, 0.65])
      a.tube(cabin, '吊索', [x, 0.22, side * 0.337], [1.52 * x, 0.99, side * 0.666], 0.051, metal, {
        sides: 6,
      })
    for (let i = 0; i < 3; i++)
      a.solid(
        cabin,
        'cylinder',
        '舷窗',
        [(i - 1) * 0.465, -0.017, 0.421 * side],
        [0.223, 0.049, 0.223],
        white,
        { rotation: [90, 0, 0], sides: 10, glow: 0.21 },
      )
  }
  for (const sign of [-1, 1])
    a.tube(ship, '系留绳', [sign * 0.82, -1.844, 0], [sign * 1.26, -3.58, 0], 0.038, metal, { sides: 6 })
}

export function port() {
  const a = new Assembly('雾航补给台', [10.1, 8.13, 15.72], [0, 3.12, 0.27], '#d7e7f1')
  landing(a)
  airship(a)
  mount(a, cargo(), [-1.5, 1.568, 1.183], 0.255, 17)
  mount(a, lamp(), [1.643, 1.565, 1.126], 0.308, 23)
  return a.scene
}

export const gamePresets = [
  { id: 'lamp', name: '霁火引航灯', category: '游戏道具 · 提手动画', build: lamp },
  { id: 'cargo', name: '脉冲补给匣', category: '游戏道具 · 开合动画', build: cargo },
  { id: 'drone', name: '云雀测绘艇', category: '游戏道具 · 飞行动画', build: drone },
  { id: 'port', name: '雾航补给台', category: '游戏场景 · 组合动画', build: port },
] as const
