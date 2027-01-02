import FileAccessSwitch from './FileAccessSwitch'
import { CheckSetting } from '../code/after-edit/Setting'
import { fileAccess } from '../core/file-access'
import { lazy, Suspense, useState } from 'react'
import { openTour } from '../onboarding/tour'
import {
  BookOpenText,
  FolderOpen,
  GraduationCap,
  Layers3,
  LayoutGrid,
  ArrowDownToLine,
  LockKeyhole,
  KeyRound,
  Plug,
  Monitor,
  MonitorSmartphone,
  Palette,
  Activity,
  PenLine,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react'
import { data, go, short, show, update, useData } from '../core/app'
import { useAccount, useBinding } from '../core/models'
import type { Theme } from '../core/types'
import { composerNames as modeLabels, composeModes } from '../core/task-mode'
import { IdentityRow, LogoutRow } from './Accounts'
import { Field, Modal, Page, Row } from './primitives'
import { PresenceSettings } from './Presence'
import { DownloadBox } from './Download'
import { clientVersion } from '../catalog/release'
import { isAndroid, platform } from '../platform'
const Diagnostics = lazy(() => import('./Diagnostics'))
const LoginDevices = lazy(() => import('./LoginDevices'))

export function SettingsPage({ theme, setTheme }: { theme: Theme; setTheme: (v: Theme) => void }) {
  const [diagnostics, inspect] = useState(false)
  const [downloads, setDownloads] = useState(false)
  const [devices, manageDevices] = useState<string>()
  const { snapshot, pendingRemoteLogout } = useAccount(),
    binding = useBinding()
  const { instructions, defaultMode, defaultFileAccess } = useData()
  const [expanded, setExpanded] = useState(false)
  const updates = (
    <Row
      icon={ArrowDownToLine}
      title="版本与更新"
      note={'灵元 ' + clientVersion}
      onClick={() => setDownloads(true)}
    />
  )
  return (
    <Page title="我的灵元" extra="settings-page">
      {pendingRemoteLogout && (
        <div className="alert-panel" role="status">
          <p>上次退出未收到服务器确认。请在「登录设备」查看记录，配对设备在「设备接力」里管理。</p>
          <button className="text-btn" onClick={() => useAccount.setState({ pendingRemoteLogout: false })}>
            知道了
          </button>
        </div>
      )}
      <div className="group-list">
        <IdentityRow />
        <Row
          icon={KeyRound}
          title="第三方 API"
          note="DeepSeek API 或自定义接口"
          onClick={() => show({ activeDialog: 'api' })}
        />
        <Row
          icon={Layers3}
          title="模型与分组"
          note={binding?.name || '灵元分组、令牌和已保存的模型'}
          onClick={() => go('models')}
        />
        {isAndroid && updates}
        {platform.kind !== 'browser' && (
          <Row
            icon={Plug}
            title="工具服务"
            note="管理 MCP 连接和工具"
            onClick={() => show({ activeDialog: 'mcp' })}
          />
        )}
        <Row icon={Wallet} title="使用记录" note="用量和费用明细" onClick={() => go('usage')} />
        {snapshot?.sessionId && snapshot.profile && (
          <Row
            icon={ShieldCheck}
            title="登录设备"
            note="核对最近活动，退出指定登录"
            onClick={() => manageDevices(snapshot.sessionId!)}
          />
        )}
        <Row
          icon={MonitorSmartphone}
          title="设备接力"
          note="通过账号或局域网连接"
          onClick={() => go('link')}
        />
      </div>
      <h2 className="section-title">使用偏好</h2>
      <div className="group-list">
        <Row
          title="工作台布局"
          icon={LayoutGrid}
          note="常用工具、桌面侧栏和手机底栏"
          onClick={() => show({ activeDialog: 'layout' })}
        />
        <Row title="外观" icon={Monitor}>
          <div className="switch-tabs">
            {(['system', 'light', 'dark'] as Theme[]).map((v, i) => (
              <button key={v} data-active={theme === v} onClick={() => setTheme(v)}>
                {['系统', '浅色', '深色'][i]}
              </button>
            ))}
          </div>
        </Row>
        <Row
          title="配色与阅读"
          icon={Palette}
          note="主题色、对话字号、行距与动效"
          onClick={() => show({ activeDialog: 'appearance' })}
        />
        <Row title="默认模式" icon={Sparkles}>
          <div className="switch-tabs">
            {composeModes.map((v) => (
              <button
                key={v}
                data-active={defaultMode === v}
                onClick={() => {
                  update({ defaultMode: v })
                  show({ mode: v })
                }}
              >
                {modeLabels[v]}
              </button>
            ))}
          </div>
        </Row>
        <Row title="新项目对话的文件权限" note="只对新关联生效。运行命令、提交和推送仍需确认。">
          <FileAccessSwitch
            value={fileAccess(defaultFileAccess)}
            label="新对话文件权限"
            pick={(value) => update({ defaultFileAccess: value })}
          />
        </Row>
        <CheckSetting />
        <PresenceSettings />
        <Row
          title="个性化"
          icon={PenLine}
          note={short(instructions, 38) || '设置你的写作习惯和工作偏好'}
          onClick={() => setExpanded(true)}
        />
      </div>
      <h2 className="section-title">帮助与数据</h2>
      <div className="group-list">
        <Row
          icon={GraduationCap}
          title="新手引导"
          note="从连接模型到保存文件"
          onClick={() => openTour(true)}
        />
        <Row
          icon={Activity}
          title="连接检查"
          note="查看服务、配对和通知状态"
          onClick={() => inspect(true)}
        />
        <Row
          icon={BookOpenText}
          title="灵元使用手册"
          note="离线可用，电脑端按 F1 打开"
          onClick={() => show({ activeDialog: 'manual' })}
        />
        <Row
          icon={GraduationCap}
          title="练习材料"
          note="离线打开论文、批注、答辩演示和 Excel 练习"
          onClick={() => go('samples')}
        />
        <Row
          icon={LockKeyhole}
          title="资料加密备份"
          note="备份、换机和导入其他平台的旧对话"
          onClick={() => go('vault')}
        />
        <Row
          icon={FolderOpen}
          title="成果打包与恢复"
          note="交付文件、准备迁移副本或导入已有成果包"
          onClick={() => go('transfer')}
        />
        <Row
          icon={ShieldCheck}
          title="隐私与权限"
          note="了解哪些数据会被发送"
          onClick={() => show({ activeDialog: 'help' })}
        />
        {!isAndroid && updates}
        {snapshot?.profile && <LogoutRow />}
      </div>
      {expanded && <Preferences close={() => setExpanded(false)} />}
      {devices && devices === snapshot?.sessionId && (
        <Suspense fallback={null}>
          <LoginDevices close={() => manageDevices(undefined)} session={devices} />
        </Suspense>
      )}
      {diagnostics && (
        <Suspense fallback={null}>
          <Diagnostics close={() => inspect(false)} />
        </Suspense>
      )}
      {downloads && <DownloadBox close={() => setDownloads(false)} />}
    </Page>
  )
}
function Preferences({ close }: { close: () => void }) {
  const [value, setValue] = useState(data().instructions)
  const [notes, setNotes] = useState(data().memories.join('\n'))
  return (
    <Modal
      title="个性化"
      hint="随任务发给模型。请勿填入密码、密钥或私人信息。"
      close={close}
      foot={
        <button
          className="btn primary"
          onClick={() => {
            update({
              instructions: value,
              memories: notes
                .split('\n')
                .map((n) => n.trim())
                .filter(Boolean),
            })
            close()
          }}
        >
          保存
        </button>
      }
    >
      <div className="form-stack">
        <Field label="自定义指令">
          <textarea
            maxLength={4200}
            value={value}
            rows={5}
            placeholder="希望灵元怎样回答你？"
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <Field label="希望记住的偏好，每行一条">
          <textarea
            rows={5}
            maxLength={2600}
            value={notes}
            placeholder="所有项目计划都保留交付负责人和时间"
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  )
}
