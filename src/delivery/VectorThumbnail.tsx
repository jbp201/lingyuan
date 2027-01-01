import { useEffect, useState } from 'react'
import { FileImage } from 'lucide-react'
import { useMedia } from '../ui/media'

export function VectorThumbnail({ source }: { source: string }) {
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const [url, update] = useState('')
  const [bad, invalid] = useState(false)
  useEffect(() => {
    if (reduced || !source || source.length > 500_000) return
    const next = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }))
    invalid(false)
    update(next)
    return () => URL.revokeObjectURL(next)
  }, [source, reduced])
  if (bad || reduced || !url) return <FileImage size={23} aria-hidden="true" />
  return <img className="ly-vector-thumb" alt="" src={url} loading="lazy" onError={() => invalid(true)} />
}
