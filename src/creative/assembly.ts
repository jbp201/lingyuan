import { between } from './geometry'
import { emptyScene, part, type SceneData, type Part, type Vec3, type Shape } from './scene'

export class Assembly {
  readonly scene: SceneData
  constructor(title: string, camera: Vec3, focus: Vec3, background: string) {
    this.scene = emptyScene(title)
    this.scene.camera = { position: camera, target: focus, fov: 32, orthographic: false }
    this.scene.lighting.background = background
  }
  folder(
    name: string,
    position: Vec3 = [0, 0, 0],
    parent?: string,
    transform: Partial<Pick<Part, 'rotation' | 'scale'>> = {},
  ) {
    const item = part('group', { name, position, parent, ...transform })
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
