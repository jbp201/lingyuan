import { Assembly } from './assembly'
import type { Part, Vec3 } from './scene'
import { motionKey, newClip, type MotionTrack } from './motion'

const steel = '#25344b'
const night = '#192336'
const teal = '#158688'
const brass = '#ecab4f'
const bone = '#f6e3b7'
const hot = '#ff7c27'
const mint = '#6cf5c7'
const alloy = { metalness: 0.69, roughness: 0.36 }
const lit = { glow: 0.72, roughness: 0.29 }
const tau = Math.PI * 2

function hinge(part: string, stops: [number, number][]): MotionTrack {
  return {
    part,
    easing: 'smooth',
    keys: stops.map(([frame, x]) => motionKey(frame, { rotation: [x, 0, 0] })),
  }
}

function bolt(
  a: Assembly,
  parent: string,
  name: string,
  point: Vec3,
  width: number,
  height: number,
  color: string,
  options: Partial<Part> = {},
) {
  return a.solid(parent, 'cylinder', name, point, [width, height, width], color, {
    sides: 12,
    ...alloy,
    ...options,
  })
}

export function lamp() {
  const a = new Assembly('霁火引航灯', [6.61, 4.64, 8.61], [0, 2.16, 0], '#d4e6eb')
  const base = a.folder('01 · 稳定座')
  a.solid(base, 'lathe', '珐琅外壳', [0, 0.3, 0], [2.26, 0.6, 2.26], teal, {
    profile: [
      [0.87, 0],
      [0.96, 0.05],
      [1, 0.18],
      [0.97, 0.29],
      [0.82, 0.47],
      [0.73, 0.81],
      [0.83, 0.95],
      [0.84, 1],
    ],
    sides: 16,
    flat: true,
    metalness: 0.32,
  })
  bolt(a, base, '防撞底圈', [0, 0.083, 0], 2.23, 0.14, steel, { sides: 16 })
  bolt(a, base, '嵌铜腰线', [0, 0.182, 0], 2.185, 0.042, brass, { sides: 16 })
  bolt(a, base, '黄铜灯盘', [0, 0.602, 0], 1.97, 0.1, brass, { sides: 16 })
  bolt(a, base, '内槽', [0, 0.67, 0], 1.79, 0.07, night, { sides: 24 })
  for (let i = 0; i < 3; i++) {
    const size = [0.41, 0.32, 0.22][i]
    bolt(
      a,
      base,
      ['旋钮座', '刻纹旋钮', '功率帽'][i],
      [0, 0.375, 0.9 + i * 0.08],
      size,
      0.11,
      [night, brass, steel][i],
      { rotation: [90, 0, 0], sides: i === 1 ? 16 : 12 },
    )
  }
  a.solid(base, 'box', '指针', [0.025, 0.414, 1.125], [0.018, 0.101, 0.022], bone, {
    rotation: [0, 0, -32],
  })

  const core = a.folder('02 · 萤晶光芯')
  bolt(a, core, '棱晶承台', [0, 0.795, 0], 0.86, 0.2, steel, { top: 0.67 })
  const crystal = a.solid(core, 'gem', '琥珀棱晶', [0, 1.55, 0], [0.91, 1.53, 0.91], hot, {
    glow: 0.65,
    rotation: [0, 27, 7],
  })
  a.solid(core, 'lathe', '密封玻璃', [0, 1.536, 0], [1.4, 1.67, 1.4], '#ffa642', {
    opacity: 0.24,
    roughness: 0.12,
    sides: 20,
    profile: [
      [0.75, 0],
      [0.94, 0.11],
      [1, 0.3],
      [1, 0.7],
      [0.94, 0.91],
      [0.75, 1],
    ],
  })
  for (const y of [0.925, 2.11])
    bolt(a, core, '发光封环', [0, y, 0], 1.369, 0.043, '#ffe89a', { ...lit, sides: 24 })
  const guard = a.folder('03 · 弓形护栏')
  for (let i = 0; i < 6; i++) {
    const angle = ((i + 0.78) * tau) / 6
    const post = a.folder(
      '支柱 ' + (i + 1),
      [Math.sin(angle) * 0.82, 1.518, Math.cos(angle) * 0.82],
      guard,
      { rotation: [0, (angle * 180) / Math.PI, 0] },
    )
    a.solid(post, 'pipe', '折弯框架', [0, 0, 0], [0.15, 1.79, 0.144], steel, {
      radius: 0.058,
      sides: 8,
      path: [
        [0, -1, -0.43],
        [0, -0.8, 0.43],
        [0, -0.38, 1],
        [0, 0.38, 1],
        [0, 0.8, 0.43],
        [0, 1, -0.43],
      ],
    })
    for (const side of [-1, 1])
      bolt(a, post, '铜套', [0, side * 0.758, 0.014], 0.18, 0.195, brass, { sides: 8 })
    bolt(a, post, '固定铆钉', [0, -0.761, 0.1], 0.084, 0.04, bone, { rotation: [90, 0, 0], sides: 6 })
  }

  const cap = a.folder('04 · 排气罩')
  bolt(a, cap, '压圈', [0, 2.383, 0], 1.965, 0.12, brass, { sides: 16 })
  a.solid(cap, 'lathe', '折面灯罩', [0, 2.695, 0], [2.22, 0.54, 2.22], teal, {
    sides: 16,
    flat: true,
    profile: [
      [1, 0],
      [1, 0.14],
      [0.83, 0.26],
      [0.54, 0.72],
      [0.5, 0.88],
      [0.5, 1],
    ],
  })
  bolt(a, cap, '遮檐边条', [0, 2.452, 0], 2.25, 0.056, steel, { sides: 16 })
  bolt(a, cap, '百叶座', [0, 3.026, 0], 0.91, 0.22, night)
  for (let i = 0; i < 10; i++) {
    const angle = (tau * i) / 10
    bolt(a, cap, '通风柱', [Math.sin(angle) * 0.472, 3.03, Math.cos(angle) * 0.472], 0.107, 0.2, brass, {
      sides: 6,
    })
  }
  bolt(a, cap, '顶帽', [0, 3.154, 0], 1.17, 0.115, brass, { top: 0.77 })
  bolt(a, cap, '帽钮', [0, 3.26, 0], 0.42, 0.14, teal, { top: 0.82 })
  const handle = a.folder('05 · 可转提手', [0, 2.613, 0])
  a.solid(handle, 'pipe', '弧形提梁', [0, 0.829, 0], [2.39, 1.84, 0.24], brass, {
    sides: 10,
    radius: 0.059,
  })
  for (const sign of [-1, 1]) {
    bolt(a, handle, '轴套', [1.055 * sign, 0, 0], 0.26, 0.48, steel, { rotation: [0, 0, 90] })
    bolt(a, handle, '插销', [1.31 * sign, 0, 0], 0.151, 0.06, brass, { rotation: [0, 0, 90] })
  }
  a.solid(handle, 'pipe', '皮革握把', [0, 1.731, 0], [1.12, 0.114, 0.08], night, {
    radius: 0.101,
    sides: 12,
    path: [
      [-1, -0.6, 0],
      [-0.5, 0.27, 0],
      [0, 0.44, 0],
      [0.5, 0.27, 0],
      [1, -0.6, 0],
    ],
  })
  a.scene.animations = [
    newClip('提手回摆', 96, false, [
      hinge(handle, [
        [0, 0],
        [16, -32],
        [37, 14],
        [57, -6],
        [76, 2.5],
        [96, 0],
      ]),
    ]),
    newClip('光芯巡转', 144, true, [
      {
        part: crystal.id,
        easing: 'linear',
        keys: [motionKey(0), motionKey(144, { rotation: [0, 360, 0] })],
      },
    ]),
  ]
  return a.scene
}

export function cargo() {
  const a = new Assembly('脉冲补给匣', [7.58, 5.74, 9.65], [0, 1.5, 0], '#e6ded8')
  const body = a.folder('01 · 复合装甲')
  const orange = '#e26932'
  const glaze = '#394d65'
  // Leave a recessed bay under the lid. Inner hardware stays below the closed lid panel.
  a.solid(body, 'rounded', '内舱', [0, 0.655, 0], [3.36, 1.11, 2.02], steel, { radius: 0.15 })
  a.solid(body, 'rounded', '下装甲', [0, 0.21, 0], [3.52, 0.29, 2.16], glaze, { radius: 0.29 })
  const tray = a.folder('三槽补给舱', [0, 1.21, 0], body)
  a.solid(tray, 'box', '缓冲垫', [0, 0.015, 0], [3.07, 0.032, 1.75], night)
  for (let i = 0; i < 3; i++) {
    const cell = a.folder('能量模块 ' + (i + 1), [(i - 1) * 0.991, 0.109, 0], tray)
    a.solid(cell, 'rounded', '电芯外壳', [0, 0, 0], [0.84, 0.176, 1.49], i === 1 ? teal : glaze, {
      radius: 0.35,
    })
    for (const s of [-1, 1]) {
      a.solid(cell, 'box', '保护箍', [0, 0.06, s * 0.459], [0.858, 0.084, 0.116], i === 1 ? brass : bone)
    }
    a.solid(cell, 'box', '电量窗', [0, 0.095, 0], [0.52, 0.019, 0.21], night)
    a.solid(cell, 'box', '状态灯', [-0.036, 0.108, 0], [0.36, 0.012, 0.065], mint, lit)
  }
  for (const side of [-1, 1]) {
    a.solid(tray, 'box', '前后舱沿', [0, 0.146, side * 0.942], [3.35, 0.29, 0.135], steel)
    a.solid(tray, 'box', '侧舱沿', [side * 1.601, 0.146, 0], [0.15, 0.29, 1.75], steel)
    a.solid(tray, 'box', '内舱隔板', [side * 0.495, 0.106, 0], [0.075, 0.196, 1.75], steel)
    a.solid(body, 'rounded', '长边护板', [0, 0.924, side * 1.02], [3.16, 1.125, 0.12], orange, {
      radius: 0.39,
    })
    for (const x of [-1.05, 1.05])
      a.solid(body, 'rounded', '悬挂带', [x, 0.92, side * 1.096], [0.118, 1.19, 0.08], bone, {
        radius: 0.33,
      })
    for (const z of [-1, 1]) {
      a.solid(body, 'rounded', '护角', [1.545 * side, 0.847, 0.95 * z], [0.43, 1.33, 0.353], glaze, {
        radius: 0.23,
      })
      a.solid(body, 'rounded', '胶脚', [1.54 * side, 0.17, 0.938 * z], [0.56, 0.34, 0.456], night, {
        radius: 0.21,
      })
      for (const y of [0.39, 1.34])
        bolt(a, body, '紧固件', [1.544 * side, y, 1.132 * z], 0.122, 0.04, brass, {
          sides: 6,
          rotation: [90, 0, 0],
        })
    }
    const sidePanel = a.folder('侧面散热板', [1.702 * side, 0.88, 0], body)
    a.solid(sidePanel, 'rounded', '护罩', [0, 0, 0], [0.14, 1.12, 1.54], glaze, { radius: 0.3 })
    for (let i = 0; i < 5; i++) {
      a.solid(
        sidePanel,
        'rounded',
        '斜向风口',
        [side * 0.072, 0.025, (i - 2) * 0.23],
        [0.054, 0.59, 0.117],
        night,
        { rotation: [-19, 0, 0], radius: 0.3 },
      )
    }
    a.solid(sidePanel, 'box', '发光线', [0.088 * side, -0.403, 0], [0.019, 0.046, 0.97], mint, lit)
  }
  const cover = a.folder('02 · 箱盖（绕 X 开合）', [0, 1.537, -1.05])
  const latches: MotionTrack[] = []
  a.solid(cover, 'rounded', '锁止垫', [0, 0.049, 1.05], [3.49, 0.127, 2.19], night, { radius: 0.4 })
  const liner = a.folder('内盖面板', [0, -0.026, 1.05], cover)
  a.solid(liner, 'rounded', '防护衬板', [0, 0, 0], [2.98, 0.026, 1.47], glaze, { radius: 0.4 })
  for (const side of [-1, 1]) {
    for (const x of [0.73, 1.025, 1.32]) {
      a.solid(liner, 'box', '加强筋', [side * x, -0.014, 0], [0.083, 0.037, 1.28], steel)
    }
    a.solid(liner, 'box', '橙色盖标', [0, -0.017, side * 0.651], [1.034, 0.029, 0.068], orange)
  }
  a.solid(liner, 'rounded', '内盖铭牌', [0, -0.016, 0], [1.08, 0.03, 0.715], night, { radius: 0.4 })
  for (const x of [-0.248, 0, 0.248])
    a.solid(liner, 'box', '脉冲标识', [x, -0.039, 0], [0.123, 0.024, 0.392], mint, {
      ...lit,
      rotation: [0, -18, 0],
    })
  a.solid(cover, 'rounded', '上装甲', [0, 0.319, 1.05], [3.59, 0.504, 2.292], glaze, { radius: 0.27 })
  a.solid(cover, 'rounded', '顶盖嵌片', [0, 0.468, 1.05], [2.666, 0.272, 1.965], orange, { radius: 0.29 })
  for (const s of [-1, 1]) {
    bolt(a, cover, '铰链', [s * 1.09, 0, 0], 0.24, 0.51, brass, { rotation: [0, 0, 90] })
    a.solid(cover, 'rounded', '提梁基座', [s * 0.55, 0.641, 1.05], [0.226, 0.208, 0.35], night, {
      radius: 0.19,
    })
    a.solid(cover, 'rounded', '顶角加固', [s * 1.545, 0.36, 1.05], [0.44, 0.558, 2.365], steel, {
      radius: 0.225,
    })
    for (const z of [-1, 1])
      a.solid(cover, 'rounded', '识别带', [s * 1.545, 0.4, 1.05 + z * 0.649], [0.469, 0.521, 0.225], bone, {
        radius: 0.3,
      })
    // Lift each clasp around its upper pin before opening the lid.
    const lock = a.folder(s < 0 ? '左拉扣' : '右拉扣', [s * 0.95, 0.315, 2.211], cover)
    a.solid(lock, 'rounded', '衬套', [0, -0.278, 0], [0.452, 0.786, 0.148], night, { radius: 0.22 })
    a.solid(lock, 'rounded', '黄铜扣', [0, -0.298, 0.048], [0.304, 0.554, 0.203], brass, {
      radius: 0.18,
      ...alloy,
    })
    bolt(a, lock, '横销', [0, -0.223, 0.16], 0.124, 0.37, bone, { rotation: [0, 0, 90] })
    bolt(a, cover, '拉扣转轴', [s * 0.95, 0.315, 2.211], 0.092, 0.51, brass, { rotation: [0, 0, 90] })
    latches.push(
      hinge(lock, [
        [0, 0],
        [5, 0],
        [14, -35],
        [27, -24],
        [55, -13],
        [89, -13],
        [122, -28],
        [135, -35],
        [145, 0],
        [150, 0],
      ]),
    )
  }
  a.solid(cover, 'pipe', '提梁', [0, 0.788, 1.05], [1.116, 0.221, 0.1], night, {
    path: [
      [-1, -1, 0],
      [-0.84, 0.91, 0],
      [-0.58, 1, 0],
      [0.58, 1, 0],
      [0.84, 0.91, 0],
      [1, -1, 0],
    ],
    radius: 0.082,
  })
  const face = a.folder('03 · 脉冲读头', [0, 0.931, 1.09])
  a.solid(face, 'rounded', '陶瓷框', [0, 0, 0], [1.36, 0.72, 0.198], bone, { radius: 0.41 })
  a.solid(face, 'rounded', '墨色面板', [0, 0, 0.086], [1.18, 0.57, 0.102], steel, { radius: 0.26 })
  for (let i = 0; i < 5; i++)
    a.solid(
      face,
      'box',
      '电量 ' + (i + 1),
      [(i - 2) * 0.188, 0, 0.146],
      [0.112, 0.273, 0.019],
      i === 4 ? glaze : mint,
      { rotation: [0, 0, -18], glow: i === 4 ? 0 : 0.7 },
    )
  a.scene.animations = [
    newClip('解锁与开合', 150, true, [
      hinge(cover, [
        [0, 0],
        [16, 0],
        [50, -86],
        [59, -82],
        [90, -82],
        [134, 0],
        [150, 0],
      ]),
      ...latches,
    ]),
  ]
  return a.scene
}

export function drone() {
  const a = new Assembly('云雀测绘艇', [5.14, 3.64, 8.75], [0, 1.25, 0], '#dedcec')
  const flight = a.folder('巡航总成', [0, 1.18, 0])
  const body = a.folder('01 · 飞行舱', [0, -1.18, 0], flight)
  const indigo = '#5147aa',
    ivory = '#f4ebd8',
    glow = '#54dcff'
  a.solid(body, 'rounded', '测绘核心', [0, 1.17, 0], [1.72, 1.32, 1.56], indigo, { radius: 0.37 })
  a.solid(body, 'rounded', '陶瓷外衣', [0, 1.387, -0.039], [1.764, 0.922, 1.609], ivory, { radius: 0.395 })
  a.solid(body, 'rounded', '舱盖', [0, 1.81, -0.12], [0.964, 0.215, 0.847], brass, { radius: 0.4 })
  const eye = a.folder('02 · 可转测绘镜头', [0, 0.03, 0.731], flight)
  for (const [i, [d, c]] of (
    [
      [1.16, night],
      [1.041, brass],
      [0.912, steel],
      [0.709, glow],
      [0.597, night],
    ] as const
  ).entries()) {
    bolt(a, eye, '镜筒 ' + (i + 1), [0, 0, i * 0.069], d, 0.149, c, {
      sides: 24,
      rotation: [90, 0, 0],
      glow: i === 3 ? 0.67 : 0,
    })
  }
  a.solid(eye, 'sphere', '蓝晶光学镜片', [0, 0, 0.371], [0.537, 0.537, 0.182], '#226496', {
    sides: 18,
    roughness: 0.14,
    metalness: 0.47,
  })
  a.solid(eye, 'sphere', '测距灯', [-0.1, 0.11, 0.457], [0.113, 0.113, 0.035], glow, { ...lit, sides: 10 })
  const tracks: MotionTrack[] = [
    {
      part: flight,
      easing: 'smooth',
      keys: [
        motionKey(0),
        motionKey(20),
        motionKey(55, { offset: [0, 0.36, 0], rotation: [0, 0, -2] }),
        motionKey(89, { offset: [0, 0.304, 0], rotation: [0, 0, 1.1] }),
        motionKey(122, { offset: [0, 0.352, 0], rotation: [0, 0, -0.7] }),
        motionKey(160),
        motionKey(180),
      ],
    },
    {
      part: eye,
      easing: 'smooth',
      keys: [
        motionKey(0),
        motionKey(38),
        motionKey(67, { rotation: [8, -19, 0] }),
        motionKey(109, { rotation: [8, 20, 0] }),
        motionKey(139),
        motionKey(180),
      ],
    },
  ]
  for (const side of [-1, 1]) {
    const wing = a.folder(side < 0 ? '03 · 左升力环' : '04 · 右升力环', [side * 1.655, 0.1, 0], flight)
    a.solid(wing, 'rounded', '翼根', [-side * 0.82, 0, 0], [0.555, 0.232, 0.45], steel, { radius: 0.27 })
    a.solid(wing, 'torus', '导风环', [0, 0, 0], [1.66, 1.66, 0.386], indigo, {
      rotation: [90, 0, 0],
      radius: 0.078,
    })
    a.solid(wing, 'torus', '防撞条', [0, 0.124, 0], [1.64, 1.64, 0.125], ivory, {
      rotation: [90, 0, 0],
      radius: 0.047,
    })
    bolt(a, wing, '电机底座', [0, -0.202, 0], 0.312, 0.072, steel)
    for (let i = 0; i < 3; i++) {
      const direction = (i * tau) / 3
      const x = Math.sin(direction),
        z = Math.cos(direction)
      a.tube(
        wing,
        '电机支架',
        [x * 0.103, -0.217, z * 0.103],
        [x * 0.683, -0.119, z * 0.683],
        0.051,
        steel,
        { sides: 8 },
      )
    }
    const rotor = a.folder(side < 0 ? '左转子' : '右转子', [0, 0, 0], wing)
    tracks.push({
      part: rotor,
      easing: 'smooth',
      keys: [motionKey(0), motionKey(180, { rotation: [0, side * 1800, 0] })],
    })
    bolt(a, rotor, '动子', [0, 0.004, 0], 0.44, 0.344, brass, { top: 0.66 })
    bolt(a, rotor, '轴灯', [0, 0.177, 0], 0.255, 0.077, glow, lit)
    for (let i = 0; i < 5; i++) {
      const angle = (i * tau) / 5
      a.solid(
        rotor,
        'box',
        '叶片',
        [Math.sin(angle) * 0.355, 0, Math.cos(angle) * 0.355],
        [0.137, 0.048, 0.368],
        steel,
        { rotation: [0, i * 72 + side * 8, side * 19] },
      )
    }
    const leg = a.folder('滑橇', [side * 0.559, 0, 0], body)
    a.solid(leg, 'pipe', '悬挂支柱', [0, 0.498, 0], [0.24, 0.691, 1.265], steel, {
      path: [
        [0, 1, -1],
        [0, 0.1, -0.87],
        [side * 0.6, -1, -0.7],
        [side * 0.6, -1, 0.7],
        [0, 0.1, 0.87],
        [0, 1, 1],
      ],
      radius: 0.067,
    })
    a.solid(leg, 'rounded', '橡胶底橇', [side * 0.071, 0.078, 0], [0.219, 0.156, 1.4], indigo, {
      radius: 0.4,
    })
    a.tube(body, '天线', [0.353 * side, 1.836, -0.31], [0.587 * side, 2.25, -0.44], 0.051, steel)
    a.solid(
      body,
      'sphere',
      '信号珠',
      [0.587 * side, 2.25, -0.44],
      [0.129, 0.129, 0.129],
      side < 0 ? hot : mint,
      { ...lit, sides: 10 },
    )
    const halo = a.solid(
      body,
      'sphere',
      side < 0 ? '左信号光晕' : '右信号光晕',
      [0.587 * side, 2.25, -0.44],
      [0.18, 0.18, 0.18],
      side < 0 ? hot : mint,
      { ...lit, opacity: 0.27, sides: 10 },
    )
    const pulses = side < 0 ? [24, 84, 144] : [54, 114]
    tracks.push({
      part: halo.id,
      easing: 'smooth',
      keys: [
        motionKey(0),
        ...pulses.flatMap((frame) => [
          motionKey(frame - 8),
          motionKey(frame, { scale: [1.48, 1.48, 1.48] }),
          motionKey(frame + 12),
        ]),
        motionKey(180),
      ],
    })
  }
  a.scene.animations = [newClip('起飞与扫描', 180, true, tracks)]
  return a.scene
}
