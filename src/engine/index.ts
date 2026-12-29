import type { Engine, EngineOptions, RunOptions, RunRequest, RunResult, StationClient } from './contracts'
import { errorText, identifier, linkSignals } from './common'
import { Providers } from './providers'
import { emptyRun, runAgent } from './run'
import { Station } from './station'

export type * from './contracts'
export { EngineError } from './common'
export { DEEPSEEK_MODEL, DEEPSEEK_ORIGIN } from './providers'
export { STATION_ORIGIN } from './station-session'
export { availableModels, estimateQuota, formatQuota, rateFor, tokenIssue } from './catalog'

export function createEngine(host: EngineOptions): Engine {
  const station = new Station(host)
  const providers = new Providers(host, station)
  const running = new Map<string, AbortController>()

  // No public method returns a bearer token, refresh cookie or provider key.
  const account: StationClient = {
    login: (login, signal) => station.login(login, signal),
    logout: () => station.logout(),
    loginDevices: (signal) => station.loginDevices(signal),
    signOutDevice: (handle, signal) => station.signOutDevice(handle, signal),
    linkSession: (signal) => station.linkSession(signal),
    snapshot: (signal) => station.snapshot(signal),
    models: (group, signal) => station.models(group, signal),
    tokens: (page, size, signal) => station.tokens(page, size, signal),
    createToken: (draft, signal) => station.createToken(structuredClone(draft), signal),
    setTokenEnabled: (id, enabled, signal) => station.setTokenEnabled(id, enabled, signal),
    usage: (query, signal) => station.usage({ ...query }, signal),
    exportUsage: (query, signal, progress) => station.exportUsage({ ...query }, signal, progress),
    spent: (range, signal) => station.spent({ ...range }, signal),
    trend: (range, signal) => station.trend({ ...range }, signal),
  }
  return {
    station: account,
    setApiKey: (route, key) => providers.setApiKey({ ...route }, key),
    hasApiKey: (route) => providers.hasApiKey({ ...route }),
    listModels: (route, signal) => providers.listModels({ ...route }, signal),
    stop: (id) => running.get(id)?.abort(),
    async run(request: RunRequest, options: RunOptions = {}): Promise<RunResult> {
      const id = request.id || identifier()
      if (running.has(id)) return { ...emptyRun(id), error: '相同任务正在执行。' }
      const controller = new AbortController()
      running.set(id, controller)
      const release = linkSignals(controller, options.signal)
      try {
        return await runAgent(id, structuredClone(request), { ...options }, controller, host, providers)
      } catch (error) {
        return { ...emptyRun(id), error: errorText(error) }
      } finally {
        running.delete(id)
        release()
      }
    },
  }
}
