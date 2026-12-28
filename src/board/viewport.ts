import type { Bounds, Point } from './contracts'
import { center } from './geometry'
import { clamp } from './model'

export interface Camera extends Point {
  scale: number
}
export interface Size {
  width: number
  height: number
}
export function local(target: HTMLElement, event: { clientX: number; clientY: number }): Point {
  const b = target.getBoundingClientRect()
  return { x: event.clientX - b.left, y: event.clientY - b.top }
}
export const project = (camera: Camera, p: Point) => ({
  x: (p.x - camera.x) / camera.scale,
  y: (p.y - camera.y) / camera.scale,
})
export const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
export const half = (s: Size) => ({ x: s.width / 2, y: s.height / 2 })
export function frame(scale: number, world: Point, screen: Point): Camera {
  return { x: screen.x - world.x * scale, y: screen.y - world.y * scale, scale }
}
export function fit(b: Bounds, view: Size) {
  const narrow = view.width <= 770
  const left = narrow ? 0 : 69,
    top = narrow ? 65 : 6
  const scale = clamp(Math.min((view.width - left - 16) / b.w, (view.height - top - 65) / b.h), 0.015, 1.35)
  return frame(scale, center(b), { x: (view.width + left) / 2, y: (view.height + top - 55) / 2 })
}
export function zoomAt(camera: Camera, factor: number, at: Point) {
  return frame(clamp(camera.scale * factor, 0.015, 4), project(camera, at), at)
}
