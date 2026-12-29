import { ArrowRight, BookOpenCheck, X } from 'lucide-react'
import { useTour, openTour, dismissTour } from './tour'
import './tour-card.css'

export default function TourCard() {
  const tour = useTour()
  if (tour.dismissed) return null
  return (
    <div className="ly-tour-intro">
      <button type="button" className="ly-tour-open" onClick={() => openTour()} aria-label="新手引导">
        <BookOpenCheck size={18} strokeWidth={1.75} />
        <strong>新手引导</strong>
        <span>{tour.started ? '继续第 ' + (tour.at + 1) + ' 步' : '6 步学会交付第一份文件'}</span>
        <ArrowRight size={15} />
      </button>
      <button className="ly-tour-close" onClick={dismissTour} aria-label="暂不显示" title="暂不显示">
        <X size={15} />
      </button>
    </div>
  )
}
