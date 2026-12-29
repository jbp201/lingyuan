import { lazy, Suspense, useEffect, useRef, useState, type ComponentType, type DragEvent } from 'react'
import {
  ArrowLeft,
  AudioLines,
  BookOpenText,
  Check,
  ChevronRight,
  FileAudio,
  FileText,
  FolderOpen,
  ListMusic,
  Mic,
  MonitorCheck,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useUI, show, scope, when, toast, safeError } from '../core/app'
import { isAndroid, isDesktop } from '../platform'
import { Confirm, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import { audioAccept, durationCeiling } from './speech/decode'
import { type Cue } from './exports/model'
import { library, type Card } from './library'
import { duration, recordOf, sample, manualIssue } from './edit'
import {
  attachAudio,
  clearRecording,
  flush,
  keepAudio,
  leaveUnsaved,
  manual,
  openSession,
  pause,
  removeRecord,
  report,
  start,
  stop,
  useSession,
} from './session'
import Transport, { playRecording } from './Transport'
import TranscriptDesk from './TranscriptDesk'
import './listen.css'
import ArchiveAudio from './ArchiveAudio'

type Capture = { close: () => void; ready: (file: File) => void }
const recorders = import.meta.glob('./*Capture.{ts,tsx}')
const desktop = recorders['./desktopCapture.tsx']
const native = recorders['./androidCapture.ts']
const CaptureDialog = desktop
  ? lazy(desktop as () => Promise<{ default: ComponentType<Capture> }>)
  : undefined
const canRecord = (isAndroid && !!native) || (isDesktop && !!CaptureDialog && !!window.lingyuan?.recording)
type Opening = Parameters<typeof openSession>[0]

function Signal() {
  return (
    <div className="lya-motif" aria-hidden>
      {Array.from({ length: 47 }, (_, n) => {
        const x = n - 23
        const v = 0.56 + 0.36 * Math.sin(n * 1.55) + 0.08 * Math.cos(n * 0.4)
        const h = 6 + Math.round((1 - Math.min(1, Math.abs(x / 25)) ** 1.35) * v * 88)
        return <i key={n} style={{ height: h + '%', animationDelay: n * -0.17 + 's' }} />
      })}
    </div>
  )
}

function Welcome({
  file,
  record,
  subtitle,
  open,
}: {
  file: () => void
  record: () => void
  subtitle: () => void
  open: (input: Opening) => void
}) {
  return (
    <section className="lya-welcome">
      <Signal />
      <h2>把声音整理成文字</h2>
      <p>本机转写普通话，按时间回听、校对。可以整理访谈稿、会议纪要、行动表或字幕。</p>
      <div className="lya-primary">
        {canRecord && (
          <button className="btn primary" onClick={record}>
            <Mic size={16} />
            录音
          </button>
        )}
        <button className={'btn ' + (canRecord ? '' : 'primary')} onClick={file}>
          <FileAudio size={17} />
          选择音频
        </button>
        <button className="btn" onClick={subtitle}>
          <Upload size={16} />
          导入字幕
        </button>
      </div>
      <small>支持 WAV、MP3 等本机音频和 SRT、VTT、灵元文字稿</small>
      <div className="lya-guide">
        <button className="text-btn" onClick={() => open(sample())}>
          <BookOpenText size={15} />
          用模拟文字练习
        </button>
        <button className="text-btn" onClick={() => open(recordOf('未命名文字稿', 0, []))}>
          <Plus size={15} />
          空白文字稿
        </button>
      </div>
    </section>
  )
}

function Collection({
  owner,
  open,
  hide,
}: {
  owner: string
  open: (id: string) => void
  hide?: () => void
}) {
  const [items, load] = useState<Card[]>()
  const [query, search] = useState('')
  const [issue, fail] = useState('')
  const [drop, ask] = useState<Card>()
  const [limit, more] = useState(24)
  useEffect(() => {
    let live = true,
      version = 0
    const refresh = () => {
      const next = ++version
      void library(owner)
        .then((v) => {
          if (live && next === version) load(v)
        })
        .catch((e) => {
          if (live) fail(safeError(e))
        })
    }
    refresh()
    window.addEventListener('lingyuan:transcript-saved', refresh)
    return () => {
      live = false
      window.removeEventListener('lingyuan:transcript-saved', refresh)
    }
  }, [owner])
  const list = items?.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
  const current = useSession((s) => s.record?.id)
  const pendingAudio = useSession((s) => s.unsavedAudio)
  return (
    <section className="lya-library">
      <div className="lya-lib-top">
        <b>
          <ListMusic size={16} />
          我的文字稿
        </b>
        <small>{items?.length || 0} 份 · 本机</small>
      </div>
      {items && items.length > 4 && (
        <div className="search-box">
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="查找文字稿"
            aria-label="查找文字稿"
          />
        </div>
      )}
      {!!items?.length &&
        list?.slice(0, limit).map((item) => (
          <div className="lya-saved" key={item.id}>
            <button
              onClick={() => {
                hide?.()
                if (current !== item.id) open(item.id)
              }}
            >
              <span>
                <FileText size={17} />
              </span>
              <span>
                <b title={item.title}>{item.title}</b>
                <small>
                  {when(item.updated)} · {duration(item.duration)} · 已核 {item.checked}/{item.count}
                  {item.audio ? ' · 含录音' : ''}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
            <IconButton
              icon={Trash2}
              label={'删除文字稿 · ' + item.title}
              size={15}
              disabled={item.id === current && pendingAudio}
              onClick={() => ask(item)}
            />
          </div>
        ))}
      {!items && !issue && <Spinner />}
      {!list?.length && items && (
        <p>
          {query
            ? '没有匹配的文字稿。'
            : '转写或导入后，文字稿会在这里保存。需要下次回听时，可在「录音保管」里保留副本。'}
        </p>
      )}
      {list && list.length > limit && (
        <button className="text-btn" onClick={() => more((n) => n + 36)}>
          再显示一组
        </button>
      )}
      {errorCaption(issue)}
      {drop && (
        <Confirm
          title="删除本机文字稿？"
          danger
          close={() => ask(undefined)}
          action="删除"
          confirm={() => removeRecord(owner, drop.id)}
        >
          将删除「{drop.title}」及其片段、标记和私人备注。
          {drop.audio ? '随文字稿保留的本机录音副本也会移除，请确认已另存需要的音频。' : ''}
          设备上的原始文件和已导出文件保留。
        </Confirm>
      )}
    </section>
  )
}

function Processing({ durationMs }: { durationMs: number }) {
  const { progress, paused, completed, audio, savedCues, checkpointIssue } = useSession()
  const manualLimit = durationMs ? manualIssue(durationMs) : ''
  const speechLimit = durationMs > durationCeiling * 1000
  if (!progress)
    return (
      <div className="lya-source-ready">
        <span>
          <AudioLines size={29} />
        </span>
        <h2>{audio?.name}</h2>
        <p>
          默认只在当前会话使用原音频。文字稿自动保存在本机，转写后可选择加密保留录音副本。提问前可以单独选择文字。
        </p>
        <div className="lya-primary">
          <button
            className="btn primary"
            disabled={speechLimit}
            onClick={() => void start(durationMs / 1000)}
          >
            <AudioLines size={17} />
            本机转写普通话
          </button>
          <button
            className="btn"
            disabled={!durationMs || !!manualLimit}
            onClick={() => manual(durationMs)}
          >
            手动分段
          </button>
        </div>
        {speechLimit && (
          <p role="status">
            {manualLimit || '本机转写最长 4 小时。可手动分段，或先把录音拆成较短的文件。'}
          </p>
        )}
        <small>
          只处理自己有权录制和使用的声音。多人重叠、口音和背景噪声可能造成误识别。本机转写单份最长 4
          小时，手动分段最长 12 小时。
        </small>
      </div>
    )
  return (
    <section className="lya-processing" aria-label="本机转写进度">
      <div className="row spread">
        <b>{paused ? '转写已暂停' : progress.label}</b>
        <strong>{progress.percent}%</strong>
      </div>
      <progress max={100} value={progress.percent} />
      <small>
        {duration(progress.elapsed)} / {duration(progress.total)} · 已生成 {progress.cues} 段
      </small>
      <div className="lya-live">
        {completed.map((c) => (
          <p key={c.id}>
            <time>{duration(c.start)}</time>
            {c.text}
          </p>
        ))}
        {progress.excerpt && <p className="lya-interim">{progress.excerpt}</p>}
      </div>
      <div className="row wrap">
        <button className="btn sm" onClick={pause}>
          {paused ? <Play size={14} /> : <Pause size={14} />}
          {paused ? '继续转写' : '暂停转写'}
        </button>
        <button className="btn sm" onClick={stop}>
          <Square size={13} />
          停止并保留已完成片段
        </button>
      </div>
      <p className="footnote">
        {savedCues ? '本机已保存 ' + savedCues + ' 段。' : '识别出完整片段后会分批保存。'}
        切换账号或退出会中止转写。离开前可点「停止并保留已完成片段」。未保存的原音频请另存。
      </p>
      {checkpointIssue && (
        <p className="alert-panel" role="alert">
          最近片段尚未保存 · {checkpointIssue}
        </p>
      )}
    </section>
  )
}

export default function ListeningRoom() {
  const owner = scope()
  const session = useSession()
  const {
    audio: file,
    record,
    progress,
    issue,
    pending,
    modified,
    loading,
    saveError,
    unsavedAudio,
  } = session
  const incoming = useUI((s) => s.listenRequest)
  const [locate, focusOn] = useState<{ id: string; record: string; cue: string }>()
  const source = useRef<HTMLInputElement>(null),
    subs = useRef<HTMLInputElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const [position, move] = useState(0)
  const [total, loaded] = useState(0)
  const [key, pick] = useState('')
  const [windowed, bound] = useState<Cue>()
  const [loop, repeat] = useState(false)
  const [playing, hear] = useState(false)
  const [folder, browse] = useState(false)
  const [capturing, capture] = useState(false)
  const [guard, preserve] = useState<{ input: Opening }>()
  const [candidate, check] = useState<File>()
  const [discard, confirmDiscard] = useState<typeof record>()
  const [dragging, drag] = useState(false)
  const [reading, wait] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const relink = useRef(false)
  const consumed = useRef('')
  const focus = record?.cues.find((x) => x.id === key)
  const active = !!record || !!file
  const unlocked = !loading && !progress && !capturing && !reading
  const open = (input: Opening) => {
    if (useSession.getState().loading) return
    audio.current?.pause()
    if (unsavedAudio) {
      preserve({ input })
      return
    }
    repeat(false)
    bound(undefined)
    pick('')
    void openSession(input).catch(report)
  }
  useEffect(() => {
    if (!incoming || consumed.current === incoming.id || !unlocked) return
    consumed.current = incoming.id
    show({ listenRequest: undefined })
    focusOn(
      incoming.record && incoming.cue
        ? { id: incoming.id, record: incoming.record, cue: incoming.cue }
        : undefined,
    )
    if (incoming.record && record?.id === incoming.record) return
    open(incoming.file || incoming.record)
  }, [incoming, unlocked])
  useEffect(() => {
    const media = audio.current
    hear(false)
    if (!media) return
    const update = () => hear(!media.paused)
    media.addEventListener('play', update)
    media.addEventListener('pause', update)
    return () => {
      media.removeEventListener('play', update)
      media.removeEventListener('pause', update)
    }
  }, [file])
  useEffect(() => {
    return () => {
      controller.current?.abort()
      void flush().catch(() => {})
    }
  }, [])
  const recorder = async () => {
    audio.current?.pause()
    capture(true)
    if (!isAndroid || !native) return
    const ctrl = (controller.current = new AbortController())
    try {
      const module = (await native()) as { recordAndroid: (s?: AbortSignal) => Promise<File | undefined> }
      const result = await module.recordAndroid(ctrl.signal)
      if (result && scope() === owner && !ctrl.signal.aborted) await openSession(result, true)
    } catch (e) {
      if (scope() === owner && !ctrl.signal.aborted) report(e)
    } finally {
      if (!ctrl.signal.aborted) capture(false)
    }
  }
  const choose = (reconnect = false) => {
    relink.current = reconnect
    source.current?.click()
  }
  const obtained = (input?: File) => {
    if (!input || !unlocked) return
    if (relink.current && record) {
      check(input)
      relink.current = false
      return
    }
    open(input)
  }
  const play = (row: Cue) => {
    const node = audio.current
    if (!node || !total) return
    if (playing && row.id === windowed?.id) {
      node.pause()
      return
    }
    if (row.start >= total) return toast('录音中没有这个时间位置。', 'alert')
    if (row.end <= row.start) return toast('请先调整这段文字的起止时间。', 'alert')
    bound(row)
    pick(row.id)
    node.currentTime = row.start / 1000
    move(row.start)
    playRecording(node)
  }
  const abandon = async (keep: boolean) => {
    if (!guard) return
    wait(true)
    try {
      if (keep) await keepAudio()
      preserve(undefined)
      if (scope() === owner) await openSession(guard.input)
    } catch (error) {
      report(error)
    } finally {
      wait(false)
    }
  }
  const dropped = (e: DragEvent) => {
    e.preventDefault()
    drag(false)
    relink.current = false
    if (e.dataTransfer.files.length > 1) return toast('一次请打开一份音频或字幕文件。', 'alert')
    obtained(e.dataTransfer.files[0])
  }
  return (
    <div
      className="ly-audio-room"
      data-ly-page="listen"
      data-working={active}
      data-drag={dragging}
      onDragOver={(e) => {
        e.preventDefault()
        if (unlocked) drag(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) drag(false)
      }}
      onDrop={dropped}
    >
      <input
        hidden
        ref={source}
        type="file"
        accept={audioAccept + ',audio/*'}
        aria-label="选取本机录音"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          obtained(f)
        }}
      />
      <input
        hidden
        ref={subs}
        type="file"
        accept=".srt,.vtt,.json"
        aria-label="导入字幕或文字稿"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          if (!/\.(srt|vtt|lytranscript\.json)$/i.test(f.name))
            return report('请选择 SRT、VTT 或 .lytranscript.json 文件。')
          open(f)
        }}
      />
      {active && (
        <header className="lya-top">
          <button
            className="text-btn"
            aria-label="返回录音整理"
            onClick={() => open(undefined)}
            disabled={!unlocked}
          >
            <ArrowLeft size={15} />
            <span>录音整理</span>
          </button>
          <small>
            {record
              ? saveError
                ? '保存失败'
                : pending
                  ? '正在保存'
                  : modified
                    ? '有新改动'
                    : record.cues.length
                      ? '已保存到本机'
                      : '空白稿'
              : '仅本机'}
          </small>
          <div className="lya-right-group">
            <IconButton
              icon={FolderOpen}
              label="打开本机文字稿"
              disabled={!unlocked}
              onClick={() => browse(true)}
            />
            <IconButton icon={Plus} label="打开另一份音频" disabled={!unlocked} onClick={() => choose()} />
            {record && (file || session.localAudio) && (
              <ArchiveAudio pause={() => audio.current?.pause()} disabled={!unlocked} />
            )}
            {file && record && !unsavedAudio && (
              <IconButton
                icon={X}
                label="解除本次音频关联"
                disabled={!unlocked}
                onClick={() => {
                  audio.current?.pause()
                  clearRecording()
                  move(0)
                  loaded(0)
                  repeat(false)
                }}
              />
            )}
          </div>
        </header>
      )}
      {issue && (
        <div role="alert" className="lya-notice">
          <span>{issue}</span>
          <IconButton icon={X} label="关闭转写消息" onClick={() => report()} />
        </div>
      )}
      {saveError && (
        <div className="lya-notice" role="alert">
          <span>{saveError}</span>
          <button className="text-btn" disabled={pending} onClick={() => void flush().catch(report)}>
            <RefreshCw size={14} />
            重试
          </button>
          <button
            className="text-btn"
            disabled={pending || !unlocked}
            onClick={() => confirmDiscard(record)}
          >
            退出此稿
          </button>
        </div>
      )}
      {discard && (
        <Confirm
          title="放弃未保存的文字修改？"
          danger
          action="放弃未保存修改"
          close={() => confirmDiscard(undefined)}
          confirm={() => {
            leaveUnsaved(discard)
            repeat(false)
            bound(undefined)
            pick('')
          }}
        >
          「{discard.title}
          」尚未成功保存。可以取消并从「导出」另存工作副本。确认后会丢弃本次未保存的文字，保留此前已存内容和外部文件。
          {unsavedAudio ? '临时录音还在，请尽快单独保存 WAV。' : ''}
        </Confirm>
      )}
      {loading && (
        <div className="lya-notice">
          <Spinner />
          正在打开本机资料
        </div>
      )}
      {incoming && !unlocked && <p className="lya-notice">结束当前操作后会再打开新收到的文件。</p>}
      {!active ? (
        <main className="lya-home" inert={loading}>
          <Welcome
            file={() => choose()}
            record={() => void recorder()}
            subtitle={() => subs.current?.click()}
            open={open}
          />
          <section className="lya-home-notice">
            <MonitorCheck size={18} />
            <span>普通话识别在本机处理，默认只保留文字稿。请保管原件，并核实数字、人名和日期。</span>
          </section>
          <Collection owner={owner} open={open} />
        </main>
      ) : (
        <main className="lya-work" inert={loading}>
          <Transport
            audio={audio}
            clip={windowed}
            clearClip={() => bound(undefined)}
            position={position}
            move={move}
            loaded={loaded}
            total={total}
            choose={() => choose(true)}
            loop={loop}
            focus={focus}
            repeat={() => repeat((n) => !n)}
          />
          {record ? (
            <TranscriptDesk
              key={record.id}
              record={record}
              locate={locate?.record === record.id ? locate : undefined}
              position={position}
              playable={!!file && total > 0}
              playing={playing}
              focus={focus}
              play={play}
              pick={pick}
            />
          ) : (
            <Processing durationMs={total} />
          )}
        </main>
      )}
      {dragging && (
        <div className="lya-drop">
          <Upload size={28} />
          在本机打开这份录音或字幕
        </div>
      )}
      {folder && (
        <Modal title="打开文字稿" hint="未保留本机副本的录音需重新选择。" close={() => browse(false)}>
          <Collection owner={owner} open={open} hide={() => browse(false)} />
        </Modal>
      )}
      {capturing && isDesktop && CaptureDialog && (
        <Suspense fallback={<Spinner />}>
          <CaptureDialog
            close={() => capture(false)}
            ready={(input) => {
              capture(false)
              if (scope() === owner) void openSession(input, true).catch(report)
            }}
          />
        </Suspense>
      )}
      {candidate && record && (
        <Confirm
          title="关联这份录音回听？"
          action="关联音频"
          close={() => check(undefined)}
          confirm={() => {
            attachAudio(candidate)
            repeat(false)
            pick('')
          }}
        >
          请确认「{candidate.name}
          」与文字稿的时间对应。关联只在当前会话生效。保存副本请用「录音保管」，不会自动重新转写。
        </Confirm>
      )}
      {guard && (
        <Modal
          title="录音还没有单独保存"
          hint="导出文字稿不包含原音频。离开此录音将释放当前录音副本。"
          small
          close={() => {
            if (!reading) preserve(undefined)
          }}
          foot={
            <>
              <button className="btn" disabled={reading} onClick={() => preserve(undefined)}>
                取消
              </button>
              <button className="btn primary" disabled={reading} onClick={() => void abandon(true)}>
                {reading ? <Spinner /> : <Check size={15} />}保存后继续
              </button>
            </>
          }
        >
          <p className="footnote">
            {file?.name} · {duration(total)}
          </p>
          <button className="text-btn lya-remove" disabled={reading} onClick={() => void abandon(false)}>
            放弃这份录音并继续
          </button>
          {errorCaption(issue)}
        </Modal>
      )}
    </div>
  )
}
