import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { loadAttachment } from '../../studio/library'
import { errorText } from '../../studio/model'
import { ErrorLine } from '../ui'

export function PageImage({ scope, id, page }: { scope: string; id: string; page: number }) {
  const [url, show] = useState('')
  const [error, fail] = useState('')
  const [scale, zoom] = useState(100)
  useEffect(() => {
    let alive = true,
      href = ''
    const load = async () => {
      const { openPdf, rasterPage } = await import('../../studio/pdf/pdf')
      const file = await loadAttachment(id, scope)
      if (!alive) return
      const pdf = openPdf(file)
      try {
        const doc = await pdf.promise
        const bytes = await rasterPage(doc, page)
        if (!alive) return
        href = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'image/jpeg' }))
        show(href)
      } finally {
        await pdf.destroy()
      }
    }
    void load().catch((e) => alive && fail(errorText(e)))
    return () => {
      alive = false
      if (href) URL.revokeObjectURL(href)
    }
  }, [scope, id, page])
  if (error) return <ErrorLine message={error} />
  if (!url)
    return (
      <p className="lyr-caption row">
        <LoaderCircle className="spin" size={15} />
        本机渲染原页…
      </p>
    )
  return (
    <div className="stack">
      <div className="row wrap">
        <span className="lyr-caption flex-1">PDF 第 {page} 页</span>
        {[100, 150, 200].map((value) => (
          <button
            key={value}
            className={'chip' + (scale === value ? ' selected' : '')}
            onClick={() => zoom(value)}
          >
            {value}%
          </button>
        ))}
      </div>
      <div className="lyr-image">
        <img src={url} alt={'PDF 原件第 ' + page + ' 页'} style={{ width: scale + '%' }} />
      </div>
    </div>
  )
}
