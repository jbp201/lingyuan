import { Capacitor } from '@capacitor/core'
import { android } from './android'
import { desktop } from './desktop'
import type { PlatformBridge } from './contracts'

const ephemeral = new Map<string, string>()
const preview: PlatformBridge = {
  kind: 'browser',
  readSecret: async (key) => ephemeral.get(key) ?? null,
  async writeSecret(key, value) {
    if (value === null) ephemeral.delete(key)
    else ephemeral.set(key, value)
  },
  async transport({ url, method, headers, body }, signal) {
    const res = await fetch(url, { method, headers, body, signal, redirect: 'error', credentials: 'omit' })
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() }
  },
  async login() {
    throw new Error('请在灵元客户端内登录。')
  },
  async saveFile(name, mime, bytes) {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: mime }))
    const a = document.createElement('a')
    a.download = name
    a.href = url
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  },
  async openUrl(url) {
    if (/^https?:\/\//.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
  },
}
export const platform: PlatformBridge = window.lingyuan
  ? desktop
  : Capacitor.getPlatform() === 'android'
    ? android
    : preview
export const isAndroid = platform.kind === 'android'
export const isDesktop = platform.kind === 'desktop'
export async function readPublic(url: string, signal: AbortSignal) {
  const reply = await platform.transport(
    { url, headers: { Accept: 'application/json, text/plain;q=0.8, */*;q=0.5' }, method: 'GET' },
    signal,
  )
  if (reply.status < 200 || reply.status >= 300) throw new Error('服务暂时无法访问（' + reply.status + '）')
  if (typeof reply.body === 'string') return reply.body
  let value = ''
  for await (const part of reply.body) value += part
  return value
}
