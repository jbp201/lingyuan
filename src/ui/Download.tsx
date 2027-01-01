import { useEffect, useState } from 'react'
import { ArrowUpRight, Copy, Download, ExternalLink, Monitor, RefreshCw, Smartphone } from 'lucide-react'
import QRCode from 'qrcode'
import {
  site,
  repo,
  bundledBuild,
  installedBuild,
  fileURL,
  latestRelease,
  compareRelease,
  type Release,
} from '../catalog/release'
import { isAndroid, platform } from '../platform'
import { toast, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import { formatBytes } from '../shared/lan'
import { IconButton, Modal, Row, Spinner } from './primitives'
import VerifyDownload from './VerifyDownload'
import { LocalDownload, DownloadStatus } from './VerifiedDownload'
const open = (url: string) => void platform.openUrl(url).catch(warn)
function PeerCard() {
  const [qr, image] = useState('')
  useEffect(() => {
    if (isAndroid) return
    let active = true
    void QRCode.toDataURL(site + '#download', { width: 384, margin: 2, color: { dark: '#141933' } })
      .then((value) => {
        if (active) image(value)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])
  return (
    <div className="download-card">
      {!isAndroid && qr && <img width={132} height={132} src={qr} alt="灵元下载页二维码" />}
      <div className="stack">
        <strong>{isAndroid ? '在电脑上安装灵元' : '扫码下载 Android 版'}</strong>
        <p className="footnote">
          {isAndroid
            ? '将下载页链接复制到电脑，选择 Windows 版。'
            : '使用手机相机扫描此码打开下载页。安装后再使用「设备接力」中的配对码。'}
        </p>
        <div className="row wrap">
          <button
            className="text-btn"
            onClick={() =>
              void copyText(site + '#download')
                .then(() => toast('已复制下载链接'))
                .catch(warn)
            }
          >
            <Copy size={14} />
            复制链接
          </button>
          <button className="text-btn" onClick={() => open(site + '#download')}>
            下载页
            <ArrowUpRight size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}

const copyDigest = (sha: string) =>
  void copyText(sha)
    .then(() => toast('已复制 SHA-256'))
    .catch(warn)

function Packages({ version, windows = false }: { version: Release; windows?: boolean }) {
  return (
    <>
      <div className="group-list ly-release-list">
        {version.files
          .filter((f) => f.type !== 'guide' && (!windows || f.type !== 'apk'))
          .map((f) => (
            <Row
              key={f.name}
              icon={f.type === 'apk' ? Smartphone : Monitor}
              title={
                f.type === 'apk'
                  ? 'Android 安装包'
                  : f.type === 'exe'
                    ? 'Windows 安装包'
                    : 'Windows 免安装版'
              }
              note={formatBytes(f.bytes)}
            >
              <IconButton icon={Copy} label="复制 SHA-256" onClick={() => copyDigest(f.sha256)} />
              <LocalDownload file={f} release={version} />
              <IconButton
                icon={window.lingyuan && f.local ? ExternalLink : Download}
                label={window.lingyuan && f.local ? '用浏览器下载' : '下载'}
                onClick={() => open(fileURL(version, f))}
              />
            </Row>
          ))}
      </div>
      <p className="footnote">
        已验证发布清单的签名。Windows 安装程序和免安装版尚未做代码签名，系统可能提示未知发布者。
      </p>
    </>
  )
}

function AndroidFile({ version, state }: { version: Release; state: ReturnType<typeof compareRelease> }) {
  const apk = version.files.find((f) => f.type === 'apk' && f.name.endsWith('.apk'))
  if (!apk) return <p className="footnote">这份发布清单没有 Android 安装包。</p>
  return (
    <section className="ly-android-upgrade" aria-label="Android 安装包">
      <div className="row spread wrap">
        <span>
          <Smartphone size={16} /> Android · {version.version} ({version.versionCode})
        </span>
        <IconButton label="复制 SHA-256" icon={Copy} onClick={() => copyDigest(apk.sha256)} />
      </div>
      {state === 'ahead' ? (
        <p>发布页的安装包较早，请保留手机上的版本。</p>
      ) : (
        <>
          <button
            className={'btn' + (state === 'update' ? ' primary' : '')}
            aria-label={
              (state === 'update' ? '下载 Android 更新' : '重新下载安装包') + ' · ' + formatBytes(apk.bytes)
            }
            onClick={() => open(fileURL(version, apk))}
          >
            <Download size={16} />
            {state === 'update' ? '下载更新' : '重新下载'} · {formatBytes(apk.bytes)}
          </button>
          <p>已验证发布清单的签名。用浏览器下载后，打开安装包覆盖安装。无需卸载，重要资料请先备份。</p>
        </>
      )}
    </section>
  )
}
export function DownloadBox({ close, peer = false }: { close: () => void; peer?: boolean }) {
  const [version, setVersion] = useState<Release>()
  const [local, setLocal] = useState(bundledBuild)
  const [busy, work] = useState(true)
  const [attempt, refresh] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    let active = true
    const timer = setTimeout(() => {
      ctrl.abort()
      if (active) work(false)
    }, 20000)
    work(true)
    setVersion(undefined)
    const installed = installedBuild().then((build) => {
      if (active) setLocal(build)
    })
    void Promise.all([latestRelease(ctrl.signal), installed])
      .then(([info]) => {
        if (active && !ctrl.signal.aborted) setVersion(info)
      })
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer)
        if (active && !ctrl.signal.aborted) work(false)
      })
    return () => {
      active = false
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [attempt])
  const state = version && compareRelease(version, local)
  const phone = isAndroid && !peer
  const label = !version
    ? '未能核对最新版本'
    : state === 'update'
      ? '发现新版本 ' + version.version
      : state === 'current'
        ? '当前已是最新版本'
        : '已安装版本高于本站当前发布版本'
  const build = local.code ? ' (' + local.code + ')' : ''
  return (
    <Modal
      title={phone ? '版本与更新' : '获取灵元'}
      hint={'当前版本 ' + local.version + build}
      close={close}
    >
      <div className="stack">
        {!phone && <PeerCard />}
        <div className="row spread">
          <strong role="status">{busy ? '正在检查版本' : label}</strong>
          {busy ? (
            <Spinner />
          ) : (
            <IconButton icon={RefreshCw} label="检查更新" onClick={() => refresh((n) => n + 1)} />
          )}
        </div>
        {!busy && !version && (
          <div className="row wrap">
            <button className="btn" onClick={() => refresh((n) => n + 1)}>
              重新检查
            </button>
            <button className="text-btn" onClick={() => open(site + '#download')}>
              前往下载页 <ArrowUpRight size={14} />
            </button>
          </div>
        )}
        <DownloadStatus />
        {version && !busy && state && (
          <>
            {phone && <AndroidFile version={version} state={state} />}
            {isAndroid && peer && <Packages version={version} windows />}
            <div className="soft-box">
              <strong>
                {version.version} · {version.date}
              </strong>
              {version.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
            {!isAndroid && <Packages version={version} />}
            {isAndroid && peer && <AndroidFile version={version} state={state} />}
          </>
        )}
        <VerifyDownload
          key={version ? version.version + '-' + version.versionCode : 'local'}
          latest={version}
        />
        {phone && (
          <details className="ly-verify ly-android-peers">
            <summary>
              <Monitor size={17} /> 获取 Windows 版
            </summary>
            <div className="stack">
              <PeerCard />
              {version && !busy && <Packages version={version} windows />}
            </div>
          </details>
        )}
        <button className="btn" onClick={() => open(repo + '/releases')}>
          <ExternalLink size={15} />
          打开 GitHub 发布页
        </button>
      </div>
    </Modal>
  )
}
