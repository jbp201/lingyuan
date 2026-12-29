import { scope, useStoreStatus } from '../core/app'
import { platform } from '../platform'
import { render } from './art'
import type { ImagePage } from './usePicture'

export const png = 'image/png'
const maxArchive = 64 * 1024 * 1024
export const fileName = (i: number) => '灵元摘录-' + String(i + 1).padStart(3, '0') + '.png'
export function assertWorkspace(owner: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (scope() !== owner || !useStoreStatus.getState().ready) throw Error('工作区已切换，请重新打开。')
}
export function canCopy() {
  return (
    typeof ClipboardItem !== 'undefined' &&
    !!navigator.clipboard?.write &&
    (!ClipboardItem.supports || ClipboardItem.supports(png))
  )
}
export function canShare(image: ImagePage) {
  if (platform.shareFile) return true
  if (!navigator.share || !navigator.canShare) return false
  try {
    return navigator.canShare({ files: [new File([image.blob], fileName(image.index), { type: png })] })
  } catch {
    return false
  }
}

export async function handoff(
  image: ImagePage,
  owner: string,
  signal: AbortSignal,
  kind: 'copy' | 'share' | 'save',
) {
  assertWorkspace(owner, signal)
  if (kind === 'copy') {
    if (!canCopy()) throw Error('此设备不支持复制图片，可另存为 PNG。')
    await navigator.clipboard.write([new ClipboardItem({ [png]: image.blob })])
    return '已复制当前图片。'
  }
  const name = fileName(image.index)
  if (kind === 'share' && !platform.shareFile) {
    if (!canShare(image)) throw Error('此设备未提供分享面板，可先保存图片。')
    await navigator.share({ files: [new File([image.blob], name, { type: png })] })
    return '已交给系统分享。'
  }
  const bytes = new Uint8Array(await image.blob.arrayBuffer())
  assertWorkspace(owner, signal)
  if (kind === 'share' && platform.shareFile) {
    await platform.shareFile(name, png, bytes)
    return '已交给系统分享。'
  }
  await platform.saveFile(name, png, bytes)
  return '已另存 ' + name
}

export async function saveZip(
  image: ImagePage,
  indices: number[],
  owner: string,
  signal: AbortSignal,
  progress: (label: string, locked?: boolean) => void,
) {
  const { layout } = image.gallery
  assertWorkspace(owner, signal)
  if (
    !indices.length ||
    new Set(indices).size !== indices.length ||
    indices.some((n) => !Number.isInteger(n) || n < 0 || n >= layout.pages.length)
  )
    throw Error('请核对导出的图片编号。')
  const { zipSync } = await import('fflate')
  const files: Record<string, Uint8Array> = Object.create(null)
  let size = 0
  const tooLarge = () => Error('图片合计超过 64 MB，请减少 ZIP 中的图片数量，分批保存。')
  for (const [k, index] of indices.entries()) {
    assertWorkspace(owner, signal)
    progress('正在生成图片 ' + (k + 1) + ' / ' + indices.length)
    const blob = index === image.index ? image.blob : await render(layout, index, signal, image.covers)
    size += blob.size
    if (size > maxArchive) throw tooLarge()
    files[fileName(index)] = new Uint8Array(await blob.arrayBuffer())
  }
  assertWorkspace(owner, signal)
  progress('正在本机打包')
  const bytes = zipSync(files, { level: 0, mtime: new Date(1980, 0, 1) })
  if (bytes.length > maxArchive) throw tooLarge()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  assertWorkspace(owner, signal)
  progress('请在系统窗口选择保存位置', true)
  await platform.saveFile('灵元摘录.zip', 'application/zip', bytes)
  return '已保存 ' + indices.length + ' 张 PNG。'
}
