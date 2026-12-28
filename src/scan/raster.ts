import type { Filter, ProcessInput, Raster } from './contract'
import { clamp, perspective, shape, usable } from './geometry'
import { maskBox } from './marks'

function project({ width, height, corners, pixels }: ProcessInput): Raster {
  if (!usable(corners)) throw new Error('请按纸张边界重新摆放四角。')
  if (corners.every(({ x, y }, i) => x === Number(i === 1 || i === 2) && y === Number(i >= 2))) {
    return { width, height, pixels }
  }
  const out = shape(width, height, corners)
  const map = perspective(corners)
  const data = new Uint8ClampedArray(out.width * out.height * 4)
  let index = 0
  for (let y = 0; y < out.height; y++) {
    const v = y / (out.height - 1)
    const tx = map.bx * v + map.cx
    const ty = map.by * v + map.cy
    const divisor = map.h * v + 1
    for (let x = 0; x < out.width; x++) {
      const u = x / (out.width - 1)
      const factor = 1 / (map.g * u + divisor)
      const px = clamp((map.ax * u + tx) * factor * (width - 1), 0, width - 1)
      const py = clamp((map.ay * u + ty) * factor * (height - 1), 0, height - 1)
      const ix = Math.floor(px),
        iy = Math.floor(py)
      const fx = px - ix,
        fy = py - iy
      const tl = 4 * (iy * width + ix),
        tr = ix + 1 < width ? tl + 4 : tl
      const delta = iy + 1 < height ? 4 * width : 0
      for (let c = 0; c < 3; c++) {
        const top = pixels[tl + c] * (1 - fx) + pixels[tr + c] * fx
        const bottom = pixels[tl + delta + c] * (1 - fx) + pixels[tr + delta + c] * fx
        data[index++] = top * (1 - fy) + bottom * fy
      }
      data[index++] = 255
    }
  }
  return { ...out, pixels: data }
}

function luma(data: Uint8ClampedArray, i: number) {
  return (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8
}

function enhance({ width, height, pixels }: Raster, filter: Filter) {
  if (filter === 'original') return
  if (filter === 'gray') {
    for (let i = 0; i < pixels.length; i += 4) {
      const tone = luma(pixels, i)
      pixels[i] = tone
      pixels[i + 1] = tone
      pixels[i + 2] = tone
    }
    return
  }
  // A summed-area table lets us estimate illumination around each pixel in constant time.
  const stride = width + 1
  const sums = new Uint32Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += luma(pixels, 4 * (y * width + x))
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row
    }
  }
  const radius = clamp(Math.round(Math.min(width, height) / 36), 8, 96)
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius),
      bottom = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius),
        right = Math.min(width, x + radius + 1)
      const total =
        sums[bottom * stride + right] -
        sums[bottom * stride + left] -
        sums[top * stride + right] +
        sums[top * stride + left]
      const mean = total / ((right - left) * (bottom - top))
      const offset = 4 * (y * width + x)
      if (filter === 'mono') {
        const tone = luma(pixels, offset) < Math.max(60, mean * 0.89 - 3) ? 0 : 255
        pixels[offset] = tone
        pixels[offset + 1] = tone
        pixels[offset + 2] = tone
      } else {
        const gain = 248 / Math.max(115, mean)
        for (let c = 0; c < 3; c++) {
          const value = pixels[offset + c]
          const cleaned = (value * gain - 128) * 1.18 + 128
          pixels[offset + c] = value * 0.14 + cleaned * 0.86
        }
      }
    }
  }
}

export function processPage(input: ProcessInput): Raster {
  const image = project(input)
  // Don't let hidden text influence the local brightness correction on surrounding pixels.
  for (const mask of input.masks ?? []) {
    const box = maskBox(mask, image.width, image.height)
    for (let y = box.top; y < box.bottom; y++) {
      const offset = y * image.width
      image.pixels.fill(255, (offset + box.left) * 4, (offset + box.right) * 4)
    }
  }
  enhance(image, input.filter)
  return image
}
