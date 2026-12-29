import { Vector3 } from 'three'
import type { Lens } from '../scene'
import { fitPose, type Plan } from './plan'

const position = (lens: Lens) => new Vector3(...lens.position)
const target = (lens: Lens) => new Vector3(...lens.target)
export function zoomedOrPanned(before: Lens | undefined, after: Lens) {
  if (!before) return false
  const a = target(before),
    b = target(after)
  const distance = position(before).distanceTo(a)
  const error = Math.max(6e-6, distance * 1e-4)
  return a.distanceTo(b) > error || Math.abs(position(after).distanceTo(b) - distance) > error
}

/** Fit only the projected footprint of each mesh at both extremes. Linear
 * translations remain inside this frustum, even when several actors move
 * together. A single bounding sphere leaves long parts tiny on phones. */
export function fitMotion(plan: Plan, lens: Lens, width: number, height: number, labels = true): Lens {
  if (plan.problem || !width || !height)
    return fitPose(plan.problem ? plan.inventory.box : plan.bounds, lens)
  const ratio = width / height
  const across = labels ? Math.min(0.18, (width < 640 ? 53 : 105) / width) : 0.045
  const tan = Math.tan((lens.fov * Math.PI) / 360) / Math.min(1, ratio)
  const tx = tan * ratio * (1 - across * 2)
  const ty = tan * 0.87
  const center = plan.bounds.getCenter(new Vector3())
  const eye = position(lens).sub(target(lens)).normalize()
  if (!eye.lengthSq()) eye.set(1, 0.65, 1.45).normalize()
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), eye).normalize()
  if (!right.lengthSq()) right.set(1, 0, 0)
  const up = new Vector3().crossVectors(eye, right)
  const point = new Vector3(),
    zero = new Vector3()
  let xHigh = -Infinity,
    xLow = -Infinity,
    yHigh = -Infinity,
    yLow = -Infinity,
    front = -Infinity
  for (const row of plan.all) {
    for (const offset of row.step ? [zero, row.delta] : [zero]) {
      for (const {
        box: { min, max },
      } of row.unit.pieces) {
        for (let corner = 0; corner < 8; corner++) {
          point
            .set(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z)
            .add(offset)
            .sub(center)
          const z = point.dot(eye)
          const depth = lens.orthographic ? 0 : z
          const x = point.dot(right) / tx,
            y = point.dot(up) / ty
          xHigh = Math.max(xHigh, x + depth)
          xLow = Math.max(xLow, -x + depth)
          yHigh = Math.max(yHigh, y + depth)
          yLow = Math.max(yLow, -y + depth)
          front = Math.max(front, z)
        }
      }
    }
  }
  // Solve |x-c| <= tx * (d-z) for the smallest camera distance d and
  // corresponding centre offset c, independently on both screen axes.
  const distance = Math.max(0.009, front * 1.05 + 0.0001, (xHigh + xLow) * 0.5, (yHigh + yLow) * 0.5)
  center.addScaledVector(right, tx * (xHigh - xLow) * 0.5).addScaledVector(up, ty * (yHigh - yLow) * 0.5)
  return { ...lens, position: eye.multiplyScalar(distance).add(center).toArray(), target: center.toArray() }
}
