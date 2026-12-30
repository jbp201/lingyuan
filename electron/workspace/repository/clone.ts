import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  address,
  endpointURL,
  type ClonePlan,
  type CloneReceipt,
} from '../../../src/code/repository/remotes'
import { inside, selectRoot, verifyRoot, type Root } from '../disk'
import { metadata, repository, stat } from '../git-policy'
import { authLabel, download, profile, type TransportProfile } from './remote-transport'
import { branchName } from './write'
import { currentHead } from './read'

const stale = () => Error('克隆确认已失效，请重新选择空文件夹。')
const interrupted = () => Error('克隆未能确认完成。请先检查目标目录。已下载的内容会原样保留。')
async function empty(root: Root, current?: Root) {
  await verifyRoot(root)
  if (current && inside(current, root.base))
    throw Error('请选择当前项目之外的空文件夹，避免嵌套仓库或影响草稿。')
  if ((await readdir(root.base)).length) throw Error('目标文件夹里已有内容。请选择一个空文件夹。')
}

type Pending = { owner: string; root: Root; record: ClonePlan; connection: TransportProfile }

export class CloneActions {
  private pending?: Pending
  private active?: { owner: string; id: string; controller: AbortController }
  constructor(
    private readonly valid: (scope: string) => void,
    private readonly pick: () => Promise<string | null>,
    private readonly current: () => Root | undefined,
  ) {}
  clear() {
    this.pending = undefined
    this.active?.controller.abort()
  }
  cancel(owner: string, id: string) {
    if (this.pending?.owner === owner && this.pending.record.id === id) this.pending = undefined
    if (this.active?.owner === owner && this.active.id === id) this.active.controller.abort()
  }
  async prepare(owner: string, url: string) {
    this.pending = undefined
    const endpoint = address(url)
    this.valid(owner)
    const location = await this.pick()
    this.valid(owner)
    if (!location) return null
    const root = await selectRoot(location, owner)
    await empty(root, this.current())
    const connection = await profile(root, endpoint)
    this.valid(owner)
    const record = {
      ...endpoint,
      id: randomUUID(),
      target: root.base,
      auth: authLabel(connection),
      expires: Date.now() + 10 * 60_000,
    }
    this.pending = { owner, root, connection, record }
    return structuredClone(record)
  }
  async apply(owner: string, id: string, remember: (root: Root) => Promise<void>): Promise<CloneReceipt> {
    const pending = this.pending
    if (!pending || owner !== pending.owner || id !== pending.record.id) throw stale()
    this.pending = undefined
    const { root, record } = pending
    const controller = new AbortController()
    const valid = () => {
      this.valid(owner)
      if (controller.signal.aborted) throw Error('已请求停止克隆。请先检查目标目录，已下载的内容会保留。')
    }
    this.active = { owner, id, controller }
    try {
      valid()
      const connection = await profile(root, record)
      if (JSON.stringify(connection) !== JSON.stringify(pending.connection) || record.expires < Date.now())
        throw stale()
      await empty(root, this.current())
      valid()
      try {
        await download(root, {
          profile: connection,
          endpoint: record,
          guard: { signal: controller.signal, valid },
        })
      } catch {
        valid()
        throw Error(
          '未能完成 HTTPS 克隆。请核对地址、网络、本机 Git 登录和目标目录。不会自动重试或删除文件。',
        )
      }
      valid()
      try {
        await verifyRoot(root)
        const entries = await readdir(root.base)
        if (entries.length !== 1 || entries[0] !== '.git') throw interrupted()
        const repo = await repository(root, 'checkout')
        const url = await repo.line([
          'config',
          '--local',
          '--no-includes',
          '--get',
          'remote.origin.url',
          '^https://[a-zA-Z0-9.-]+/[^#%?:@[:space:]]+$',
        ])
        if (
          repo.reader.binary !== connection.binary ||
          url !== endpointURL(record) ||
          (await stat(join(metadata(root), 'index')))
        )
          throw interrupted()
        const branch = branchName(repo.branch)
        const notices: string[] = []
        if (repo.head) {
          const contents = await repo.run(['ls-tree', '--full-tree', '-r', '-z', repo.head], {
            limit: 12 * 1024 * 1024,
          })
          const paths = new Set<string>()
          for (const item of contents.toString('utf8').split('\0')) {
            if (!item) continue
            const location = item.slice(item.indexOf('\t') + 1)
            const folded = location.normalize('NFC').toLowerCase()
            if (
              !/^(?:(?:100644|100755|120000) blob|160000 commit) [a-f0-9]+\t/.test(item) ||
              paths.has(folded) ||
              /[\p{Cc}\p{Cf}\uFFFD\\:*?"<>|]/u.test(location) ||
              location.split('/').some((p) => !p || /^(?:\.{1,2}|\.git)$/i.test(p) || /[ .]$/.test(p))
            )
              throw interrupted()
            paths.add(folded)
          }
          if (contents.includes('120000 blob ')) notices.push('符号链接以普通文本保留。')
          if (contents.includes('160000 commit ')) notices.push('子模块未初始化。')
          // Build the empty index first. checkout-index without --force refuses
          // existing files, even if one appeared after destination selection.
          // Materialize links as text and never initialize submodules.
          await verifyRoot(root)
          if ((await readdir(root.base)).length !== 1 || (await stat(join(metadata(root), 'index'))))
            throw interrupted()
          valid()
          const checkout = [
            '-c',
            'core.symlinks=false',
            '-c',
            'core.protectNTFS=true',
            '-c',
            'submodule.recurse=false',
          ]
          await repo.run([...checkout, 'read-tree', repo.head])
          valid()
          await repo.run([...checkout, 'checkout-index', '--all', '--index'])
          await repo.run([...checkout, 'diff-files', '--quiet', '--ignore-submodules=all', '--'])
          if ((await currentHead(repo.reader)) !== repo.head) throw interrupted()
        }
        valid()
        const receipt: CloneReceipt = { target: root.base, branch, head: repo.head }
        try {
          await remember(root)
          receipt.folderId = root.project.id
        } catch {
          valid()
          notices.push('本次未能加入最近文件夹，可直接打开已克隆的目录。')
        }
        valid()
        if (notices.length) receipt.notice = notices.join(' ')
        return receipt
      } catch {
        valid()
        throw Error(
          '已下载仓库，未能确认工作文件完整。请检查目标目录。含特殊路径或自定义策略时请用原 Git 工具处理。',
        )
      }
    } finally {
      this.active = undefined
    }
  }
}
