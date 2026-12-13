import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { HELP, parseEnvCommand } from './commands'
import { WEATHER_GRACE_MS, appendSegment, formatEnvironment, formatStatus, type EnvironmentState } from './format'
import { PANEL_TOGGLES, WEATHER_PROVIDERS, cycle, nextRefresh, normalizeSettings, sanitizeInline, type EnvSettings, type ToggleGroup } from './settings'
import { PMSET, POWERSHELL, SCUTIL, SYSCTL, SYSTEM_SCRIPT, encodePowerShell, parsePmset, parseSystemJson, type SystemInfo } from './system'
import { fetchWeather, geocodeCity, safeError, type LocationInfo, type RequestJson, type WeatherInfo } from './weather'

type $ = EngineInterface

/** What `$.store` keeps across sessions under `weather`. Battery and device stay in memory only. */
type WeatherCache = {
  /** language | provider | city: a cache for one combination is never shown for another. */
  key: string
  locationKey: string
  location: LocationInfo | null
  weather: WeatherInfo | null
  weatherFetchedAt: number
  weatherError: string
  lastAttemptAt: number
}

const USER_AGENT = 'claude-code-environment-context/0.2.2'
const TICK_MS = 5 * 60_000
const SYSTEM_TTL_MS = 5 * 60_000
const FIRST_FETCH_WAIT_MS = 8_000
const DIALOG = 'env-settings'

const statusAtom = atom({ plugin: 'environment-context', key: 'status' } as const, null)
const panelAtom = atom({ plugin: 'environment-context', key: 'panel' } as const, { revision: 0, note: '' })

const weatherKey = (s: EnvSettings) => `${s.language}|${s.weatherProvider}|${s.city.toLocaleLowerCase()}`
const locationKey = (s: EnvSettings) => `${s.language}|${s.city.toLocaleLowerCase()}`

// Host facts live in memory for this process, as DSH kept them in the Host.
let system: SystemInfo | null = null
let systemError = ''
let systemFetchedAt = 0
let systemInFlight: Promise<void> | null = null
let weatherInFlight: { key: string; promise: Promise<void> } | null = null

async function readSettings($: $): Promise<EnvSettings> {
  return normalizeSettings(await $.store.get('settings'))
}

async function readCache($: $): Promise<WeatherCache | null> {
  const raw = (await $.store.get('weather')) as WeatherCache | undefined
  return raw && typeof raw === 'object' && typeof raw.key === 'string' ? raw : null
}

function requestJson($: $): RequestJson {
  return async (url, options) => {
    let response
    try {
      response = await $.http.fetch(url.toString(), {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        timeoutMs: options?.timeoutMs ?? 10_000,
      })
    } catch (error) {
      throw new Error(`${url.hostname}: ${safeError(error)}`)
    }
    if (!response.ok) throw new Error(`${url.hostname} HTTP ${response.status}`)
    if (response.text.length > 1_000_000) throw new Error(`${url.hostname}: response too large`)
    try {
      return JSON.parse(response.text)
    } catch {
      throw new Error(`${url.hostname}: invalid JSON`)
    }
  }
}

/** A host tool's output; a non-zero exit rejects with what it said on stderr. */
async function runTool($: $, argv: string[]): Promise<string> {
  const ran = await $.process.run(argv, { timeoutMs: 10_000 })
  if (ran.exitCode !== 0) throw new Error(ran.stderr.trim().slice(0, 240) || `${argv[0]} exit ${ran.exitCode}`)
  return ran.stdout
}

function refreshSystem($: $): Promise<void> {
  systemInFlight ??= (async () => {
    try {
      const machine = await $.session.machine()
      if (/darwin/i.test(machine.sysname)) {
        const [battery, name, model] = await Promise.allSettled([
          runTool($, [PMSET, '-g', 'batt']),
          runTool($, [SCUTIL, '--get', 'ComputerName']),
          runTool($, [SYSCTL, '-n', 'hw.model']),
        ])
        const out = (r: PromiseSettledResult<string>) => (r.status === 'fulfilled' ? r.value : '')
        system = {
          device: {
            name: sanitizeInline(out(name), 80),
            model: sanitizeInline(out(model), 80) || machine.machine,
            platform: `${machine.sysname} ${machine.release}`.trim(),
          },
          battery: battery.status === 'fulfilled' ? parsePmset(battery.value) : null,
          timeZoneName: '',
          utcOffsetMinutes: -new Date(await $.clock.now()).getTimezoneOffset(),
        }
        if (battery.status === 'rejected') throw battery.reason
      } else if (!/windows|mingw|msys|cygwin/i.test(machine.sysname)) {
        // Off Windows and macOS: keep what the engine knows, no battery.
        system = {
          device: { name: '', model: machine.machine, platform: `${machine.sysname} ${machine.release}`.trim() },
          battery: null,
          timeZoneName: '',
          utcOffsetMinutes: -new Date(await $.clock.now()).getTimezoneOffset(),
        }
      } else {
        const ran = await $.process.run(
          [POWERSHELL, '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(SYSTEM_SCRIPT)],
          { timeoutMs: 20_000 },
        )
        if (ran.exitCode !== 0) throw new Error(ran.stderr.trim().slice(0, 240) || `PowerShell exit ${ran.exitCode}`)
        system = parseSystemJson(ran.stdout)
      }
      systemError = ''
    } catch (error) {
      // Never reuse an old battery reading: drop it, keep the rest.
      systemError = safeError(error)
      if (system) system = { ...system, battery: null }
    }
    systemFetchedAt = await $.clock.now()
  })().finally(() => {
    systemInFlight = null
  })
  return systemInFlight
}

function refreshWeather($: $, s: EnvSettings, force: boolean): Promise<void> {
  const key = weatherKey(s)
  if (weatherInFlight?.key === key) return weatherInFlight.promise
  const promise = (async () => {
    const old = await readCache($)
    const knownLocation = old?.locationKey === locationKey(s) ? old.location : null
    const startedAt = await $.clock.now()
    const fetch = requestJson($)
    let location = force ? null : knownLocation
    let fetched: WeatherInfo | null = null
    let weatherError = ''
    try {
      location ??= await geocodeCity(s.city, s.language, fetch)
      fetched = await fetchWeather(s.weatherProvider, location, s.language, fetch)
    } catch (error) {
      weatherError = safeError(error)
    }
    // The answer can land late. By then the settings may name another city, or
    // another refresh (this session's or another one's) may have stored a newer
    // reading: the cache holds one slot, so read it again before writing over it.
    if (weatherKey(await readSettings($)) !== key) return
    const latest = await readCache($)
    const same = latest?.key === key ? latest : null
    if (!fetched && same && same.weatherFetchedAt >= startedAt) return
    const next: WeatherCache = {
      key,
      locationKey: locationKey(s),
      location: location ?? knownLocation,
      weather: fetched ?? same?.weather ?? null,
      weatherFetchedAt: fetched ? await $.clock.now() : (same?.weatherFetchedAt ?? 0),
      weatherError,
      lastAttemptAt: startedAt,
    }
    await $.store.set('weather', next)
  })().finally(() => {
    if (weatherInFlight?.promise === promise) weatherInFlight = null
  })
  weatherInFlight = { key, promise }
  return promise
}

async function currentState($: $, s: EnvSettings): Promise<EnvironmentState> {
  const cache = await readCache($)
  const same = cache?.key === weatherKey(s) ? cache : null
  return {
    system,
    location: same?.location ?? (cache?.locationKey === locationKey(s) ? cache.location : null),
    weather: same?.weather ?? null,
    weatherFetchedAt: same?.weatherFetchedAt ?? 0,
    weatherError: same?.weatherError ?? '',
    systemFetchedAt,
  }
}

async function setStatus($: $, text: string | undefined): Promise<void> {
  await update($, statusAtom, () => text ?? null)
}

async function updateStatus($: $): Promise<void> {
  const s = await readSettings($)
  await setStatus($, formatStatus(await currentState($, s), s, await $.clock.now()))
}

/** Tells the /env dialog to redraw, with a line on what just happened. */
async function note($: $, text: string): Promise<void> {
  await update($, panelAtom, panel => ({ revision: panel.revision + 1, note: text }))
}

/** The weather line after a refresh: what the status line shows, or why it failed. */
async function weatherNote($: $, s: EnvSettings): Promise<string> {
  const state = await currentState($, s)
  if (state.weatherError) return `天气刷新失败：${state.weatherError}`
  return `已刷新：${formatStatus(state, s, await $.clock.now()) ?? `${state.location?.city || s.city}`}`
}

/** A change from the dialog: store it, redraw, and fetch again what it touched. */
async function applyPatch($: $, patch: Partial<EnvSettings>, refetch: 'none' | 'weather' | 'all'): Promise<void> {
  const s = normalizeSettings({ ...(await readSettings($)), ...patch })
  await $.store.set('settings', s)
  await updateStatus($)
  if (refetch === 'none' || !s.enabled) return note($, '已保存。')
  await note($, '已保存，正在刷新…')
  // Not awaited: the dialog stays live while the network answers.
  void (async () => {
    const jobs = [s.injectWeather || s.showStatus ? refreshWeather($, s, refetch === 'all') : Promise.resolve()]
    if (refetch === 'all') jobs.push(refreshSystem($))
    await Promise.allSettled(jobs)
    await updateStatus($)
    await note($, await weatherNote($, s))
  })()
}

/** Background refresh: system facts every tick, weather once its period has passed. */
async function tick($: $): Promise<void> {
  const s = await readSettings($)
  if (!s.enabled) return
  const now = await $.clock.now()
  const jobs: Promise<void>[] = []
  if (s.injectBattery || s.injectDevice || s.injectTime || s.injectTimezone || s.injectWeekday) jobs.push(refreshSystem($))
  if (s.injectWeather || s.showStatus) {
    const cache = await readCache($)
    const same = cache?.key === weatherKey(s) ? cache : null
    const due = !same || now - Math.max(same.weatherFetchedAt, same.lastAttemptAt) >= s.weatherRefreshMinutes * 60_000
    if (due) jobs.push(refreshWeather($, s, false))
  }
  await Promise.allSettled(jobs)
  await updateStatus($)
}

/** Before a prompt: wait (briefly) only for what has never been fetched at all. */
async function ensureFresh($: $, s: EnvSettings): Promise<void> {
  const now = await $.clock.now()
  const jobs: Promise<void>[] = []
  if (!system || now - systemFetchedAt > SYSTEM_TTL_MS * 2) jobs.push(refreshSystem($))
  if (s.injectWeather) {
    const cache = await readCache($)
    const same = cache?.key === weatherKey(s) ? cache : null
    // Never read, or too old to inject: worth a short wait, at most one try a minute.
    const isExpired = same?.weather && now - same.weatherFetchedAt >= s.weatherRefreshMinutes * 60_000 + WEATHER_GRACE_MS
    if (!same || ((!same.weather || isExpired) && now - same.lastAttemptAt > 60_000)) jobs.push(refreshWeather($, s, false))
    else if (now - Math.max(same.weatherFetchedAt, same.lastAttemptAt) >= s.weatherRefreshMinutes * 60_000) void refreshWeather($, s, false)
  }
  if (jobs.length) await Promise.race([Promise.allSettled(jobs), $.clock.sleep(FIRST_FETCH_WAIT_MS)])
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Earlier versions pinned a notice (drawn with a warning mark); the status line replaces it.
    $.ui.status(undefined)
    await $.command.register({
      name: 'env',
      description: '环境上下文：时间、天气、电量与设备信息的注入设置',
      argumentHint: '[status|on|off|city <城市>|show <项目> on|off|test|help]',
    })
    $.clock.after(1, () => void tick($))
    $.clock.every(TICK_MS, () => void tick($))
    await updateStatus($)
    return started
  })

  // The environment rides after each prompt the person types, never in the
  // system prompt: the prefix stays byte-stable and the prompt cache keeps hitting.
  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta) return next(e)
    const s = await readSettings($)
    if (!s.enabled) return next(e)
    await ensureFresh($, s)
    const state = await currentState($, s)
    const now = await $.clock.now()
    await setStatus($, formatStatus(state, s, now))
    const text = formatEnvironment(state, s, now)
    return text ? next({ ...e, context: [...(e.context ?? []), text] }) : next(e)
  })

  // Drawn into the status line under the prompt: dim text, no warning mark.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const status = await read($, statusAtom)
    return status ? next({ ...e, props: { ...e.props, text: appendSegment(e.props.text, status, e.props.columns) } }) : next(e)
  })

  // `/env` with no arguments: the settings as a dialog, walked with the arrows.
  on('ui.render', { component: 'Pane', requestId: DIALOG }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const panel = await read($, panelAtom)
    const s = await readSettings($)
    const mark = (isOn: boolean) => (isOn ? '[✓] ' : '[ ] ')
    const toggle = (key: ToggleGroup['key'], label: string, indent: string) => (
      <Button key={key} plain onPress={() => applyPatch($, { [key]: !s[key] } as Partial<EnvSettings>, key === 'injectWeather' || key === 'showStatus' ? 'weather' : 'none')}>
        {`${indent}${mark(Boolean(s[key]))}${label}`}
      </Button>
    )
    return (
      <Box flexDirection="column">
        <Button key="enabled" plain autoFocus onPress={() => applyPatch($, { enabled: !s.enabled }, 'all')}>
          {`${mark(s.enabled)}环境注入（每条消息后附加）`}
        </Button>
        <Input
          key="city"
          label="地点"
          value={s.city}
          placeholder="城市名，例如 武汉"
          submitLabel="保存"
          onSubmit={value => {
            const city = sanitizeInline(value, 80)
            void (city ? applyPatch($, { city }, 'weather') : note($, '请给出城市名。'))
          }}
        />
        <Button key="language" plain onPress={() => applyPatch($, { language: cycle(['zh', 'en'] as const, s.language) }, 'weather')}>
          {`    语言：${s.language === 'zh' ? '中文' : 'English'}`}
        </Button>
        <Button key="provider" plain onPress={() => applyPatch($, { weatherProvider: cycle(WEATHER_PROVIDERS, s.weatherProvider) }, 'weather')}>
          {`    天气源：${s.weatherProvider}`}
        </Button>
        <Button key="refresh-minutes" plain onPress={() => applyPatch($, { weatherRefreshMinutes: nextRefresh(s.weatherRefreshMinutes) }, 'none')}>
          {`    刷新间隔：每 ${s.weatherRefreshMinutes} 分钟`}
        </Button>
        <Text dimColor>── 注入项目</Text>
        {PANEL_TOGGLES.flatMap(group => [
          toggle(group.key, group.label, ''),
          ...(s[group.key] ? (group.children ?? []).map(child => toggle(child.key, child.label, '    ')) : []),
        ])}
        <Text dimColor>──</Text>
        <Button key="refresh-now" plain onPress={() => applyPatch($, {}, 'all')}>
          {'    立即刷新'}
        </Button>
        {panel.note ? <Text>{panel.note}</Text> : null}
        <Text dimColor>↑↓ 移动 · Enter 切换 · Esc 关闭 · /env help 查看全部命令</Text>
      </Box>
    )
  })

  on('command.run', { command: 'env' }, async ($, e) => {
    if (!e.args.trim()) {
      await update($, panelAtom, panel => ({ revision: panel.revision + 1, note: '' }))
      const opened = await $.ui.open({ id: DIALOG, title: '环境注入设置', focus: true, closeOnEscape: true, holdToasts: true, rows: 30 })
      if (opened.isPlaced) return { text: '环境注入设置：↑↓ 移动，Enter 切换，Esc 关闭。' }
    }
    const command = parseEnvCommand(e.args)
    if (command.kind === 'help') return { text: HELP }
    if (command.kind === 'error') return { text: command.message }

    let message = ''
    let s = await readSettings($)
    if (command.kind === 'set') {
      s = normalizeSettings({ ...s, ...command.patch })
      await $.store.set('settings', s)
      message = command.message
    }
    if (command.kind === 'test' || (command.kind === 'set' && s.enabled)) {
      await Promise.allSettled([refreshSystem($), s.injectWeather ? refreshWeather($, s, command.kind === 'test') : Promise.resolve()])
    } else if (command.kind === 'status' && s.enabled) {
      // A fresh process has read nothing yet: wait briefly, as a prompt does.
      await ensureFresh($, s)
    }
    // Another change may have landed while the network answered: report what is set now.
    s = await readSettings($)
    const state = await currentState($, s)
    const now = await $.clock.now()
    await setStatus($, formatStatus(state, s, now))

    const lines: string[] = []
    if (message) lines.push(message, '')
    lines.push(
      `状态：${s.enabled ? '开启' : '关闭'} · 语言：${s.language} · 地点：${s.city} · 天气源：${s.weatherProvider} · 每 ${s.weatherRefreshMinutes} 分钟刷新`,
    )
    if (state.weather) lines.push(`天气来源：${state.weather.source}${state.weather.fallbackErrors.length ? `（前序失败：${state.weather.fallbackErrors.join('；')}）` : ''}`)
    if (state.weatherError) lines.push(`天气刷新失败：${state.weatherError}`)
    if (systemError) lines.push(`系统信息读取失败：${systemError}`)
    const preview = formatEnvironment(state, s, now)
    lines.push('', preview ? `每条消息后附加的内容：\n${preview}` : '当前不注入任何内容。', '', '输入 /env help 查看全部选项。')
    return { text: lines.join('\n') }
  })
}
