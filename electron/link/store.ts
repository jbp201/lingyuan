import type { Secrets } from '../vault'
import { X509Certificate, randomUUID } from 'node:crypto'
import os from 'node:os'
import { generate } from 'selfsigned'
import { isLanAddress, type Device } from '../../src/shared/lan'

export type BoundDevice = Device & { digest: string }
export type HostKeys = { cert: string; key: string; id: string; name: string }
export async function getKeys(vault: Secrets) {
  const key = 'link/identity/v1'
  let saved = await vault.read(key)
  if (saved) {
    const found: HostKeys = JSON.parse(saved)
    if (new Date(new X509Certificate(found.cert).validTo).getTime() > Date.now() + 86400_000) return found
  }
  const id = randomUUID()
  const name = os.hostname().slice(0, 48) || '灵元电脑'
  const { cert, private: privateKey } = await generate(
    [{ name: 'commonName', value: 'Lingyuan Desktop' }],
    {
      keyType: 'ec',
      curve: 'P-256',
      algorithm: 'sha256',
      notBeforeDate: new Date(Date.now() - 86400_000),
      notAfterDate: new Date(Date.now() + 3 * 365 * 86400_000),
      extensions: [
        { name: 'basicConstraints', cA: false, critical: true },
        { name: 'keyUsage', digitalSignature: true, critical: true },
        { name: 'extKeyUsage', serverAuth: true },
        { name: 'subjectAltName', altNames: [{ type: 2, value: 'lingyuan.local' }] },
      ],
    },
  )
  const result = { id, name, cert, key: privateKey }
  await vault.write(key, JSON.stringify(result))
  if (saved) await vault.write('link/paired/v1', null)
  return result
}
export function addresses() {
  const candidates = Object.entries(os.networkInterfaces()).flatMap(([nic, items]) =>
    (items ?? [])
      .filter((item) => !item.internal && item.family === 'IPv4' && isLanAddress(item.address))
      .map((item) => ({
        address: item.address,
        weight: /vmware|hyper-v|vethernet|wsl|vpn|virtual|docker|tunnel|tailscale|zerotier|虚拟/i.test(nic)
          ? 4
          : item.address.startsWith('169.254.')
            ? 3
            : /wifi|wi-fi|wlan|无线/i.test(nic)
              ? 0
              : 1,
      })),
  )
  return Array.from(new Set(candidates.sort((a, b) => a.weight - b.weight).map((i) => i.address)))
}
export class DeviceBook {
  private peers = new Map<string, BoundDevice>()
  constructor(private vault: Secrets) {}
  async load() {
    const source = await this.vault.read('link/paired/v1')
    this.peers.clear()
    for (const d of (source ? JSON.parse(source) : []) as BoundDevice[]) this.peers.set(d.id, d)
  }
  get(id: string) {
    return this.peers.get(id)
  }
  all() {
    return Array.from(this.peers.values()).map(({ digest: _, ...entry }) => entry)
  }
  async save(record: BoundDevice) {
    this.peers.set(record.id, record)
    await this.persist()
  }
  async forget(id: string) {
    this.peers.delete(id)
    await this.persist()
  }
  private persist() {
    return this.vault.write('link/paired/v1', JSON.stringify([...this.peers.values()]))
  }
}
