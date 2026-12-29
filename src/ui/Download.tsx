import { useEffect, useState } from 'react'
import { ArrowUpRight, Copy, Download, ExternalLink, Monitor, RefreshCw, Smartphone } from 'lucide-react'
import QRCode from 'qrcode'
import {
  site,
  repo,
  clientVersion,
  fileURL,
  latestRelease,
  versionGreater,
  type Release,
} from '../catalog/release'
import { isAndroid, platform } from '../platform'
import { toast, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import { formatBytes } from '../shared/lan'
import { IconButton, Modal, Row, Spinner } from './primitives'
import VerifyDownload from './VerifyDownload'
import { LocalDownload, DownloadStatus } from './VerifiedDownload'
export function DownloadBox({ close }: { close: () => void }) {
  const [qr, image] = useState('')
  const [version, setVersion] = useState<Release>()
  const [busy, work] = useState(true)
  const [attempt, refresh] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 20000)
    work(true)
    void latestRelease(ctrl.signal)
      .then((info) => {
        if (!ctrl.signal.aborted) setVersion(info)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setVersion(undefined)
      })
      .finally(() => {
        clearTimeout(timer)
        work(false)
      })
    void QRCode.toDataURL(site + '#download', { width: 384, margin: 2, color: { dark: '#141933' } }).then(
      image,
    )
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [attempt])
  const open = (url: string) => void platform.openUrl(url).catch(warn)
  return (
    <Modal title="获取灵元" hint={'当前版本 ' + clientVersion} close={close}>
      <div className="stack">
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
                  void copyText(site)
                    .then(() => toast('已复制下载链接'))
                    .catch(warn)
                }
              >
                <Copy size={14} />
                复制链接
              </button>
              <button className="text-btn" onClick={() => open(site)}>
                下载页
                <ArrowUpRight size={13} />
              </button>
            </div>
          </div>
        </div>
        <div className="row spread">
          <strong>
            {busy
              ? '正在检查版本'
              : !version
                ? '可从发布页查看版本'
                : versionGreater(version.version)
                  ? '发现新版本 ' + version.version
                  : version.version === clientVersion
                    ? '当前已是最新版本'
                    : '已安装版本高于本站当前发布版本'}
          </strong>
          {busy ? (
            <Spinner />
          ) : (
            <IconButton icon={RefreshCw} label="检查更新" onClick={() => refresh((n) => n + 1)} />
          )}
        </div>
        <DownloadStatus />
        {version && !busy && (
          <>
            <div className="soft-box">
              <strong>
                {version.version} · {version.date}
              </strong>
              {version.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
            <div className="group-list ly-release-list">
              {version.files
                .filter((f) => ['apk', 'exe', 'zip'].includes(f.type))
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
                    <IconButton
                      icon={Copy}
                      label="复制 SHA-256"
                      onClick={() =>
                        void copyText(f.sha256)
                          .then(() => toast('已复制 SHA-256'))
                          .catch(warn)
                      }
                    />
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
        )}
        <VerifyDownload key={version?.version || 'local'} latest={version} />
        <button className="btn" onClick={() => open(repo + '/releases')}>
          <ExternalLink size={15} />
          打开 GitHub 发布页
        </button>
      </div>
    </Modal>
  )
}
