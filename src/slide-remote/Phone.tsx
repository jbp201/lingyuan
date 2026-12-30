import { useLayoutEffect } from 'react'
import { ChevronLeft, ChevronRight, Monitor, MonitorOff, Unlink } from 'lucide-react'
import { Modal, Spinner } from '../ui/primitives'
import { slides, useSlides } from './runtime'
import { permitted } from './protocol'
import './phone.css'

export function SlidePhone() {
  const current = useSlides((s) => s.current)
  useLayoutEffect(() => () => slides.end(), [])
  if (!current) return null
  const { target, phase, view } = current
  const pending = current.pending || current.delayed
  const end = () => slides.end()
  if (!view)
    return (
      <Modal
        title="手机翻页"
        close={end}
        small
        extra="ly-slide-invite"
        foot={
          <>
            <button className="btn" type="button" onClick={end}>
              {phase === 'joining' ? '取消连接' : '拒绝'}
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={phase !== 'offered'}
              onClick={() => slides.accept()}
            >
              {phase === 'joining' ? (
                <>
                  <Spinner />
                  等待电脑确认
                </>
              ) : (
                '接受本次邀请'
              )}
            </button>
          </>
        }
      >
        <strong>{target.name}</strong> 邀请你控制这一次灵元放映。
        <p>可前后翻页。仅当电脑另行开启时才可黑屏或查看当前页讲者备注。离开控制页或锁屏会断开。</p>
      </Modal>
    )
  const status = current.delayed
    ? '等待最新页码'
    : pending
      ? '等待电脑确认'
      : view.picking
        ? '电脑正在选页'
        : view.black
          ? '已黑屏'
          : '已连接'
  return (
    <Modal
      title="手机翻页"
      hint={target.name}
      close={end}
      extra="ly-slide-phone"
      small
      foot={
        <div className="ly-slide-actions">
          <div className="ly-slide-moves">
            <button
              type="button"
              disabled={pending || !permitted(view, 'previous')}
              onClick={() => slides.move('previous')}
            >
              <ChevronLeft size={23} />
              上一步
            </button>
            <button
              type="button"
              disabled={pending || !permitted(view, 'next')}
              onClick={() => slides.move('next')}
            >
              下一步
              <ChevronRight size={23} />
            </button>
          </div>
          <div className="ly-slide-sub">
            {view.canBlank && (
              <button
                type="button"
                disabled={pending || view.picking}
                onClick={() => slides.move(view.black ? 'restore' : 'blank')}
              >
                {view.black ? (
                  <>
                    <Monitor size={17} />
                    恢复画面
                  </>
                ) : (
                  <>
                    <MonitorOff size={17} />
                    黑屏
                  </>
                )}
              </button>
            )}
            <button type="button" onClick={end}>
              <Unlink size={16} />
              断开
            </button>
          </div>
        </div>
      }
    >
      <div className="ly-slide-position" aria-live="polite" aria-atomic="true">
        <span>{status}</span>
        <div>
          <b>{view.page}</b>
          <small>/ {view.pages} 页</small>
        </div>
        {view.steps > 1 && (
          <span>
            第 {view.step} / {view.steps} 步
          </span>
        )}
      </div>
      {view.note !== undefined && !view.black && !view.picking && (
        <section className="ly-slide-note" key={view.page}>
          <small>当前页演讲备注</small>
          <p>{view.note || '本页没有备注'}</p>
        </section>
      )}
    </Modal>
  )
}
