import { BookOpenCheck, X } from 'lucide-react'
import { useTour, openTour, dismissTour } from './tour'
import './tour-card.css'

export default function TourCard() {
  const tour = useTour()
  if (tour.dismissed) return null
  return (
    <div className="ly-tour-intro">
      <button type="button" className="ly-tour-open" onClick={() => openTour()} aria-label="新手引导">
        <BookOpenCheck size={15} strokeWidth={1.75} />
        <span>{tour.started ? '继续引导 · ' + (tour.at + 1) + '/6' : '新手引导'}</span>
      </button>
      <button className="ly-tour-close" onClick={dismissTour} aria-label="暂不显示" title="暂不显示">
        <X size={15} />
      </button>
    </div>
  )
}
