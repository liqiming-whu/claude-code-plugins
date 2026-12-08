// The environment block the model reads after each prompt. The layout and the
// wording follow dsh-environment-context's formatEnvironment (src/context.ts);
// time is computed from the host's UTC offset so no Intl time zone data is needed.
import type { EnvSettings, Language } from './settings'
import { sanitizeInline } from './settings'
import type { SystemInfo } from './system'
import type { LocationInfo, WeatherInfo } from './weather'

export type EnvironmentState = {
  system: SystemInfo | null
  location: LocationInfo | null
  weather: WeatherInfo | null
  /** When the weather was fetched (ms since epoch); 0 when never. */
  weatherFetchedAt: number
  /** The last weather or location refresh error; with an older weather kept, that weather is stale. */
  weatherError: string
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const pad = (n: number) => String(n).padStart(2, '0')
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, ''))
const field = (zh: boolean, cn: string, en: string, value: string) => `${zh ? cn : en}${zh ? '：' : ': '}${value}`

export function utcOffsetOf(state: EnvironmentState, nowMs: number): number {
  return state.system?.utcOffsetMinutes ?? -new Date(nowMs).getTimezoneOffset()
}

/** The wall clock at `offsetMinutes` east of UTC, read through the UTC getters. */
function wallClock(nowMs: number, offsetMinutes: number) {
  const d = new Date(nowMs + offsetMinutes * 60_000)
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
    hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds(), weekday: d.getUTCDay(),
  }
}

export function formatLocalTime(nowMs: number, offsetMinutes: number, language: Language): string {
  const t = wallClock(nowMs, offsetMinutes)
  if (language === 'zh') return `${t.year}年${t.month}月${t.day}日 ${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}`
  const h12 = t.hour % 12 === 0 ? 12 : t.hour % 12
  return `${MONTHS_EN[t.month - 1]} ${t.day}, ${t.year}, ${h12}:${pad(t.minute)}:${pad(t.second)} ${t.hour < 12 ? 'AM' : 'PM'}`
}

export function formatWeekday(nowMs: number, offsetMinutes: number, language: Language): string {
  const { weekday } = wallClock(nowMs, offsetMinutes)
  return (language === 'zh' ? WEEKDAYS_ZH : WEEKDAYS_EN)[weekday] ?? ''
}

export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+'
  const abs = Math.abs(offsetMinutes)
  return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

function formatStamp(ms: number, offsetMinutes: number): string {
  const t = wallClock(ms, offsetMinutes)
  return `${t.year}-${pad(t.month)}-${pad(t.day)} ${pad(t.hour)}:${pad(t.minute)}`
}

/** Old weather is stale when its last refresh failed, or when it outlived three refresh periods. */
export function isWeatherStale(state: EnvironmentState, settings: EnvSettings, nowMs: number): boolean {
  if (!state.weather) return false
  if (state.weatherError) return true
  return nowMs - state.weatherFetchedAt > settings.weatherRefreshMinutes * 3 * 60_000
}

export function formatEnvironment(state: EnvironmentState, s: EnvSettings, nowMs: number): string {
  if (!s.enabled) return ''
  const zh = s.language === 'zh'
  const unavailable = zh ? '暂不可用' : 'unavailable'
  const offset = utcOffsetOf(state, nowMs)
  const lines = [zh ? '【现实环境信息】' : '[Current environment]']

  if (s.injectTime) lines.push(field(zh, '当前时间', 'Local time', formatLocalTime(nowMs, offset, s.language)))
  if (s.injectTimezone) {
    const name = sanitizeInline(state.system?.timeZoneName, 80)
    const utc = formatUtcOffset(offset)
    lines.push(field(zh, '时区', 'Time zone', name ? (zh ? `${utc}（${name}）` : `${utc} (${name})`) : utc))
  }
  if (s.injectWeekday) lines.push(field(zh, '星期', 'Weekday', formatWeekday(nowMs, offset, s.language)))

  if (s.injectWeather) {
    const w = state.weather
    if (s.showLocation) lines.push(field(zh, '地点', 'Location', sanitizeInline(state.location?.label || unavailable)))
    if (s.showCondition) lines.push(field(zh, '天气', 'Weather', sanitizeInline(w?.condition || unavailable, 80)))
    if (s.showTemperature && finite(w?.temperature)) {
      let t = field(zh, '温度', 'Temperature', `${num(w.temperature)}°C`)
      if (s.showFeelsLike && finite(w.feelsLike)) t += zh ? `（体感：${num(w.feelsLike)}°C）` : ` (feels like ${num(w.feelsLike)}°C)`
      lines.push(t)
    }
    if (s.showHumidity && finite(w?.humidity)) lines.push(field(zh, '湿度', 'Humidity', `${num(w.humidity)}%`))
    if (s.showWind && finite(w?.windSpeed)) {
      const dir = w.windDirection ? ` ${sanitizeInline(w.windDirection, 24)}` : ''
      lines.push(field(zh, '风速', 'Wind', `${num(w.windSpeed)} km/h${dir}`))
    }
  }

  if (s.injectBattery) {
    const b = state.system?.battery
    if (b) {
      lines.push(field(zh, '电量', 'Battery', `${Math.round(b.percentage)}%`))
      if (s.showCharging) lines.push(field(zh, '充电状态', 'Charging', b.charging ? (zh ? '充电中' : 'yes') : (zh ? '未充电' : 'no')))
    } else {
      lines.push(field(zh, '电量', 'Battery', unavailable))
    }
  }

  if (s.injectDevice) {
    const d = state.system?.device
    const platform = sanitizeInline(d?.platform, 80) || (zh ? '未知平台' : 'unknown platform')
    const name = sanitizeInline(s.customDeviceName || d?.name, 80) || unavailable
    lines.push(zh ? '设备信息：' : 'Device:')
    if (s.showDeviceName) lines.push(field(zh, '设备名称', 'Name', name))
    if (s.showDeviceModel) lines.push(field(zh, '设备型号', 'Model', sanitizeInline(d?.model, 80) || unavailable))
    if (s.showDevicePlatform) lines.push(field(zh, '平台', 'Platform', platform))
  }

  if (s.injectWeather && isWeatherStale(state, s, nowMs)) {
    const at = formatStamp(state.weatherFetchedAt, offset)
    lines.push(field(zh, '数据状态', 'Data status', zh ? `天气使用旧缓存（采集于 ${at}）` : `Weather is using stale cache (captured at ${at})`))
  }

  return lines.join('\n')
}

const ICONS: [RegExp, string][] = [
  [/雷|thunder/i, '⛈️'],
  [/雪|snow|sleet|冰/i, '❄️'],
  [/雨|rain|drizzle|shower/i, '🌧️'],
  [/雾|霾|fog|mist|haze|smoke/i, '🌫️'],
  [/阴|overcast/i, '☁️'],
  [/云|cloud|fair/i, '⛅'],
  [/晴|clear|sunny/i, '☀️'],
]

/** One short line for the status bar: place, condition and temperature. */
export function formatStatus(state: EnvironmentState, s: EnvSettings, nowMs: number): string | undefined {
  if (!s.enabled || !s.showStatus) return undefined
  const w = state.weather
  const place = state.location?.city || s.city
  if (!s.injectWeather || !w) return `🌐 ${place} · ${s.language === 'zh' ? '天气暂不可用' : 'weather unavailable'}`
  const icon = ICONS.find(([re]) => re.test(w.condition))?.[1] ?? '🌡️'
  const temp = finite(w.temperature) ? ` ${num(Math.round(w.temperature * 10) / 10)}°C` : ''
  const stale = isWeatherStale(state, s, nowMs) ? (s.language === 'zh' ? '（旧缓存）' : ' (stale)') : ''
  return `${icon} ${place} · ${w.condition}${temp}${stale}`
}

const SEPARATOR = '  │  '

/** Terminal columns a string takes: CJK and emoji two, joiners and variation selectors none. */
export function displayWidth(text: string): number {
  let width = 0
  // eslint-disable-next-line no-control-regex
  for (const ch of text.replace(/\x1b\[[0-9;]*m/g, '')) {
    const cp = ch.codePointAt(0)!
    if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x300 && cp <= 0x36f)) continue
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x2600 && cp <= 0x27bf)
    width += wide ? 2 : 1
  }
  return width
}

/**
 * Our segment after whatever the status line already holds: on its last line
 * while it fits in `columns`, else on a line of its own, so the row's edge
 * never cuts it. (persona-hub carries the same helper: each plugin stands alone.)
 */
export function appendSegment(text: string | null | undefined, segment: string, columns = Infinity): string {
  if (!text) return segment
  const last = text.slice(text.lastIndexOf('\n') + 1)
  if (!last) return `${text}${segment}`
  const fits = displayWidth(last) + displayWidth(SEPARATOR) + displayWidth(segment) <= columns
  return fits ? `${text}${SEPARATOR}${segment}` : `${text}\n${segment}`
}
