import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { openStudio, scope, toast, useStoreStatus } from '../core/app'
import { createWork, flushStudioItem, loadWork, removeWork } from '../studio/library'
import { fileStem, type Deck, type Work, type SlideTheme } from '../studio/model'
import { mimeTypes } from '../studio/ingest'
import { Gallery } from '../studio/slides/themes/Gallery'
import { themes } from '../studio/slides/format'
import '../studio/studio.css'
import '../studio/slides/deck.css'

function guard(owner: string) {
  if (owner !== scope() || !useStoreStatus.getState().ready)
    throw Error('本机工作区已切换，请重新打开演示。')
}
async function current(owner: string, id: string) {
  guard(owner)
  await flushStudioItem(id, owner)
  guard(owner)
  const work = await loadWork(id, owner)
  guard(owner)
  if (work.kind !== 'slides' || work.content.kind !== 'slides' || !work.content.slides.length)
    throw Error('这份演示没有可预览的页面。')
  return { ...work, content: work.content }
}

function FromMessage({ owner, work, close }: { owner: string; work: Work<Deck>; close: () => void }) {
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    const leave = () => {
      alive.current = false
      close()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    const unsubscribe = useStoreStatus.subscribe((s) => {
      if (s.scope !== owner || !s.ready) leave()
    })
    if (scope() !== owner) leave()
    return () => {
      alive.current = false
      window.removeEventListener('lingyuan:scope-leave', leave)
      unsubscribe()
    }
  }, [owner, close])
  async function confirmSource() {
    const latest = await current(owner, work.id)
    if (!alive.current || latest.revision !== work.revision)
      throw Error('原演示已更新，请关闭预览后重新选择风格。')
  }
  function title(style: SlideTheme) {
    const original =
      work.title
        .trim()
        .replace(/\.pptx$/i, '')
        .trim() || '演示文稿'
    return Array.from(original).slice(0, 95).join('') + ' · ' + themes[style].label
  }
  async function copy(content: Deck, style: SlideTheme) {
    await confirmSource()
    guard(owner)
    const next = await createWork(title(style), content, owner, { duplicateOnConflict: true })
    if (!alive.current || owner !== scope()) {
      await removeWork(next.id, owner)
      return
    }
    close()
    openStudio({ kind: 'slides', itemId: next.id })
  }
  async function download(content: Deck, style: SlideTheme) {
    await confirmSource()
    const [{ writeDeck }, { saveToFolder }] = await Promise.all([
      import('../studio/slides/pptx-export'),
      import('../folders/delivery'),
    ])
    guard(owner)
    const name = title(style)
    const bytes = await writeDeck(name, content)
    await confirmSource()
    guard(owner)
    const saved = await saveToFolder(undefined, fileStem(name) + '.pptx', mimeTypes.pptx, bytes)
    if (saved && alive.current && scope() === owner) {
      close()
      toast('已保存「' + themes[style].label + '」风格的 PPTX。')
    }
  }
  return (
    <div className="lyx-studio ly-themed-portal">
      <Gallery mode="copy" deck={work.content} close={close} apply={copy} download={download} />
    </div>
  )
}

export async function chooseSlideStyle(owner: string, id: string, close: () => void) {
  const work = await current(owner, id)
  return createPortal(<FromMessage owner={owner} work={work} close={close} />, document.body)
}
