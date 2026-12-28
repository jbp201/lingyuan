import { useState } from 'react'
import { Copy, DiamondMinus, DiamondPlus, Focus, Pause, RotateCcw, Trash2 } from 'lucide-react'
import { Confirm, IconButton, Modal } from '../ui/primitives'
import type { SceneEditor } from './editor'
import { Triplet, type InspectorProps } from './Properties'
import type { MotionSession } from './motion-session'
import { branchFlag } from './scene'
import {
  FPS,
  MAX_FRAMES,
  interpolation,
  motionStarts,
  startClip,
  nextClipName,
  resizeClip,
  secondText,
  type MotionClip,
  type MotionStart,
} from './motion'

type SettingsProps = {
  editor: SceneEditor
  session: MotionSession
  clip?: MotionClip
  close: () => void
}

export function ClipSettings({ editor, session, clip, close }: SettingsProps) {
  const [preset, choose] = useState<MotionStart>('blank')
  const [custom, rename] = useState<string>()
  const name = custom ?? clip?.name ?? nextClipName(session.clips, motionStarts[preset][1])
  const node = editor.active
  const target =
    node &&
    !branchFlag(node, editor.scene.parts, 'locked') &&
    !branchFlag(node, editor.scene.parts, 'hidden')
      ? node
      : undefined
  const [duration, setDuration] = useState(String(clip?.frames ?? 90))
  const [loop, setLoop] = useState(clip?.loop ?? true)
  const [stretch, setStretch] = useState(true)
  const [deleting, confirm] = useState(false)
  const [error, warn] = useState('')
  const frames = Number(duration)
  const valid = Number.isInteger(frames) && frames > 0 && frames <= MAX_FRAMES
  function apply(duplicate = false) {
    try {
      const title =
        duplicate && clip && name.trim() === clip.name
          ? nextClipName(session.clips, clip.name + ' 副本')
          : name.trim()
      const options = { name: title, frames, loop }
      const next = clip ? resizeClip(clip, options, stretch) : startClip(options, preset, target)
      if (duplicate) next.id = crypto.randomUUID()
      editor.putClip(next)
      session.choose(
        next,
        clip ? (stretch ? Math.round((session.frame * frames) / clip.frames) : session.frame) : 0,
      )
      close()
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法保存动作。')
    }
  }
  return (
    <Modal
      title={clip ? '动作设置' : '新建动作'}
      close={close}
      extra="lyg-modal lyg-clip-dialog"
      small
      foot={
        <>
          {clip && <IconButton label="删除动作" icon={Trash2} onClick={() => confirm(true)} />}
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!valid || !name.trim()}
            type="submit"
            form="lyg-edit-clip"
          >
            {clip ? '应用设置' : '创建动作'}
          </button>
        </>
      }
    >
      <form
        id="lyg-edit-clip"
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault()
          apply()
        }}
      >
        {!clip && target && (
          <label className="field">
            <span>起始动作</span>
            <select
              aria-label="起始动作"
              value={preset}
              onChange={(event) => choose(event.target.value as MotionStart)}
            >
              {Object.entries(motionStarts).map(([id, [label]]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <small>
              {preset === 'blank'
                ? '选择预设可为「' + target.name + '」生成可编辑的关键帧。'
                : '目标为「' + target.name + '」，创建后可调整时间和姿态。'}
            </small>
          </label>
        )}
        <label className="field">
          <span>动作名称</span>
          <input
            value={name}
            maxLength={60}
            onChange={(event) => rename(event.currentTarget.value)}
            onFocus={(event) => event.currentTarget.select()}
            placeholder="例如，打开箱盖"
          />
        </label>
        <label className="field">
          <span>结束帧 · 每秒 {FPS} 帧</span>
          <input
            aria-label="结束帧"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_FRAMES}
            step={1}
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
          />
          <small>
            {valid
              ? '从第 0 帧开始，时长 ' + secondText(frames)
              : '请输入 1 至 ' + MAX_FRAMES + ' 的整数。'}
          </small>
        </label>
        <div className="lyg-duration">
          {[1, 2, 3, 5, 10].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={n * FPS === frames}
              onClick={() => setDuration(String(n * FPS))}
            >
              {n} 秒
            </button>
          ))}
        </div>
        {!!clip?.tracks.length && (
          <label className="row">
            <input
              type="checkbox"
              checked={stretch}
              onChange={(event) => setStretch(event.target.checked)}
            />
            时长变化时按比例调整关键帧
          </label>
        )}
        <label className="row">
          <input type="checkbox" checked={loop} onChange={(event) => setLoop(event.target.checked)} />
          循环预览
        </label>
        {clip && (
          <button
            className="btn"
            type="button"
            disabled={!valid || !name.trim()}
            onClick={() => apply(true)}
          >
            <Copy size={15} />
            复制为新动作
          </button>
        )}
        {error && (
          <p className="lyg-error" role="alert">
            {error}
          </p>
        )}
      </form>
      {deleting && clip && (
        <Confirm
          danger
          title="删除这个动作？"
          action="删除动作"
          close={() => confirm(false)}
          confirm={() => {
            editor.removeClip(clip.id)
            session.choose(editor.scene.animations?.[0])
            close()
          }}
        >
          将移除「{clip.name}」的所有轨道，保留基础模型和其他动作。可以撤销。
        </Confirm>
      )}
    </Modal>
  )
}

function MoveFrame({ session }: { session: MotionSession }) {
  const [target, setTarget] = useState(String(session.frame))
  const frame = Number(target)
  const valid =
    !!target.trim() &&
    Number.isInteger(frame) &&
    frame >= 0 &&
    frame <= (session.clip?.frames ?? 0) &&
    frame !== session.frame
  return (
    <form
      className="lyg-retime"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && session.track) session.retime(session.track.part, session.frame, frame)
      }}
    >
      <label>
        移动到帧
        <input
          type="number"
          min={0}
          max={session.clip?.frames}
          step={1}
          inputMode="numeric"
          value={target}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setTarget(e.target.value)}
        />
      </label>
      <button type="submit" disabled={!valid}>
        移动
      </button>
    </form>
  )
}

type Props = Pick<InspectorProps, 'editor' | 'stage'> & { session: MotionSession }
export function MotionProperties({ editor, stage, session: s }: Props) {
  const [removing, confirm] = useState(false)
  const node = editor.active
  const { pose, track, key, frame } = s
  if (!node || !pose || !s.clip)
    return (
      <div className="lyg-fields">
        <h3>设置动画姿态</h3>
        <small>{!s.clip ? '在时间轴新建动作，然后选择图层。' : '请选择要添加关键帧的部件或分组。'}</small>
      </div>
    )
  if (s.playing)
    return (
      <div className="lyg-fields lyg-action-fields">
        <h3>{s.clip.name}</h3>
        <small>正在预览动作。暂停后可调整当前帧的姿态。</small>
        <button onClick={s.pause}>
          <Pause size={14} />
          暂停并编辑
        </button>
      </div>
    )
  return (
    <>
      <div className="lyg-fields lyg-motion-heading">
        <h3>
          <span title={node.name}>{node.name || '未命名对象'}</span>
          <IconButton
            label="聚焦对象"
            icon={Focus}
            size={15}
            onClick={() => stage.current?.focus(node.id)}
          />
        </h3>
        <small>
          {s.canEdit
            ? '左右拖动轴标签或点数字输入。改动会记录在当前帧。'
            : '请先在图层中显示并解锁对象及其所属组。'}
        </small>
      </div>
      <fieldset className="lyg-action-fields" disabled={!s.canEdit}>
        <div className="lyg-fields">
          <h3>
            第 {frame} 帧 · {secondText(frame)}
            <IconButton label="记录基础姿态" icon={RotateCcw} size={15} onClick={s.reset} />
          </h3>
          <Triplet
            name="位置"
            value={pose.position}
            preview={
              s.canEdit
                ? (position) => stage.current?.previewPart(node.id, { ...pose, position })
                : undefined
            }
            change={(position, drag) => s.record({ position }, drag ? 'key' : 'field')}
          />
          <Triplet
            name="旋转 °"
            value={pose.rotation}
            step={5}
            preview={
              s.canEdit
                ? (rotation) => stage.current?.previewPart(node.id, { ...pose, rotation })
                : undefined
            }
            change={(rotation, drag) => s.record({ rotation }, drag ? 'key' : 'field')}
          />
          <Triplet
            name="缩放"
            value={pose.scale}
            positive
            preview={
              s.canEdit ? (scale) => stage.current?.previewPart(node.id, { ...pose, scale }) : undefined
            }
            change={(scale, drag) => s.record({ scale }, drag ? 'key' : 'field')}
          />
          <button className="lyg-key-action" onClick={key ? () => s.deleteKey() : s.addKey}>
            {key ? <DiamondMinus size={15} /> : <DiamondPlus size={15} />}
            {key ? '删除当前关键帧' : '在此记录关键帧'}
          </button>
          {!track && <small>首次在其他帧记录时，会在第 0 帧补上基础姿态。</small>}
          {track?.keys.length === 1 && (
            <small>这条轨道只有一个姿态。移到其他时间点再调整即可形成动作。</small>
          )}
        </div>
        <div className="lyg-fields">
          <h3>关键帧与轨道</h3>
          <div className="lyg-key-pair">
            <button disabled={!key} onClick={s.copy}>
              复制姿态
            </button>
            <button
              title={s.copied ? '来自 ' + s.copied.name + ' 的第 ' + s.copied.key.frame + ' 帧' : undefined}
              disabled={!s.copied}
              onClick={s.paste}
            >
              {key ? '粘贴并覆盖' : '粘贴姿态'}
            </button>
          </div>
          {s.copied && (
            <small>
              已复制「{s.copied.name}」第 {s.copied.key.frame} 帧相对基础造型的变化。
            </small>
          )}
          {key && <MoveFrame key={frame} session={s} />}
          {track && (
            <>
              <label className="lyg-parent">
                <span>轨道插值</span>
                <select
                  aria-label="轨道插值"
                  value={track.easing}
                  onChange={(e) => s.ease(e.target.value as keyof typeof interpolation)}
                >
                  {Object.entries(interpolation).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {
                  {
                    smooth: '在每个关键帧前减速，到达后再加速。',
                    linear: '匀速过渡。可输入 360° 或更多，保留整圈旋转。',
                    step: '保持当前姿态，到下一关键帧立即切换。',
                  }[track.easing]
                }
              </small>
              <button onClick={() => confirm(true)}>
                <Trash2 size={14} />
                移除这条轨道
              </button>
            </>
          )}
        </div>
      </fieldset>
      {removing && track && (
        <Confirm
          danger
          title="移除动画轨道？"
          action="移除轨道"
          close={() => confirm(false)}
          confirm={() => s.deleteKey(true)}
        >
          「{node.name}」在此动作中的 {track.keys.length} 个关键帧会被移除。可撤销。
        </Confirm>
      )}
    </>
  )
}
