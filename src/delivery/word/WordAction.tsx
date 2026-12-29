import { lazy, Suspense, useState } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import { scope } from '../../core/app'
import { Spinner } from '../../ui/primitives'

const Review = lazy(() => import('./WordReview'))

export function WordAction({ id }: { id: string }) {
  const [owner, show] = useState('')
  return (
    <>
      <button
        type="button"
        className="ly-out-link ly-word-link"
        aria-haspopup="dialog"
        title="预览文稿版式，另存 Word 或可编辑副本"
        onClick={() => show(scope())}
      >
        <PanelsTopLeft size={15} />
        套用版式
      </button>
      {owner && (
        <Suspense fallback={<Spinner />}>
          <Review key={owner + '-' + id} id={id} owner={owner} close={() => show('')} />
        </Suspense>
      )}
    </>
  )
}
