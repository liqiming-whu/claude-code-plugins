export type Language = 'zh' | 'en'
export type WeatherProvider = 'auto' | 'open-meteo' | 'met-norway' | 'wttr.in'

export const WEATHER_PROVIDERS: readonly WeatherProvider[] = ['auto', 'open-meteo', 'met-norway', 'wttr.in']

export type EnvSettings = {
  enabled: boolean
  language: Language
  city: string
  weatherProvider: WeatherProvider
  weatherRefreshMinutes: number
  injectTime: boolean
  injectTimezone: boolean
  injectWeekday: boolean
  injectWeather: boolean
  showLocation: boolean
  showCondition: boolean
  showTemperature: boolean
  showFeelsLike: boolean
  showHumidity: boolean
  showWind: boolean
  injectBattery: boolean
  showCharging: boolean
  injectDevice: boolean
  showDeviceName: boolean
  showDeviceModel: boolean
  showDevicePlatform: boolean
  customDeviceName: string
  showStatus: boolean
}

export const DEFAULT_SETTINGS: EnvSettings = {
  enabled: true,
  language: 'zh',
  city: '武汉',
  weatherProvider: 'auto',
  weatherRefreshMinutes: 30,
  injectTime: true,
  // Off by default: the time already carries the offset, and the place and the
  // device say more about the person than a reply usually needs.
  injectTimezone: false,
  injectWeekday: true,
  injectWeather: true,
  showLocation: false,
  showCondition: true,
  showTemperature: true,
  showFeelsLike: true,
  showHumidity: true,
  showWind: true,
  injectBattery: true,
  showCharging: true,
  injectDevice: false,
  showDeviceName: true,
  showDeviceModel: true,
  showDevicePlatform: true,
  customDeviceName: '',
  showStatus: true,
}

type BooleanKey = { [K in keyof EnvSettings]: EnvSettings[K] extends boolean ? K : never }[keyof EnvSettings]

/** `/env show <item> on|off` items: English names and the Chinese labels the prompt uses. */
export const TOGGLES: Readonly<Record<string, BooleanKey>> = {
  time: 'injectTime', 时间: 'injectTime',
  timezone: 'injectTimezone', 时区: 'injectTimezone',
  weekday: 'injectWeekday', 星期: 'injectWeekday',
  weather: 'injectWeather', 天气: 'injectWeather',
  location: 'showLocation', 地点: 'showLocation',
  condition: 'showCondition', 天气状况: 'showCondition',
  temperature: 'showTemperature', 温度: 'showTemperature',
  feelslike: 'showFeelsLike', 体感: 'showFeelsLike',
  humidity: 'showHumidity', 湿度: 'showHumidity',
  wind: 'showWind', 风速: 'showWind',
  battery: 'injectBattery', 电量: 'injectBattery',
  charging: 'showCharging', 充电状态: 'showCharging',
  device: 'injectDevice', 设备: 'injectDevice',
  devicename: 'showDeviceName', 设备名称: 'showDeviceName',
  devicemodel: 'showDeviceModel', 设备型号: 'showDeviceModel',
  platform: 'showDevicePlatform', 平台: 'showDevicePlatform',
  status: 'showStatus', 状态栏: 'showStatus',
}

export function sanitizeInline(value: unknown, max = 160): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/** Merge whatever the store held over the defaults, keeping only well-typed values. */
export function normalizeSettings(raw: unknown): EnvSettings {
  const out: EnvSettings = { ...DEFAULT_SETTINGS }
  if (!raw || typeof raw !== 'object') return out
  const input = raw as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof EnvSettings)[]) {
    const value = input[key]
    const fallback = DEFAULT_SETTINGS[key]
    if (typeof fallback === 'boolean' && typeof value === 'boolean') (out as Record<string, unknown>)[key] = value
  }
  if (input.language === 'zh' || input.language === 'en') out.language = input.language
  if (typeof input.city === 'string' && sanitizeInline(input.city, 80)) out.city = sanitizeInline(input.city, 80)
  if (WEATHER_PROVIDERS.includes(input.weatherProvider as WeatherProvider)) out.weatherProvider = input.weatherProvider as WeatherProvider
  if (typeof input.weatherRefreshMinutes === 'number' && Number.isFinite(input.weatherRefreshMinutes)) {
    out.weatherRefreshMinutes = Math.min(180, Math.max(5, Math.round(input.weatherRefreshMinutes)))
  }
  if (typeof input.customDeviceName === 'string') out.customDeviceName = sanitizeInline(input.customDeviceName, 80)
  return out
}

/** The /env dialog's switches: each item, and those that only matter while it is on. */
export type ToggleGroup = { key: BooleanKey; label: string; children?: readonly { key: BooleanKey; label: string }[] }

export const PANEL_TOGGLES: readonly ToggleGroup[] = [
  { key: 'injectTime', label: '时间' },
  { key: 'injectTimezone', label: '时区' },
  { key: 'injectWeekday', label: '星期' },
  {
    key: 'injectWeather',
    label: '天气',
    children: [
      { key: 'showLocation', label: '地点' },
      { key: 'showCondition', label: '天气状况' },
      { key: 'showTemperature', label: '温度' },
      { key: 'showFeelsLike', label: '体感' },
      { key: 'showHumidity', label: '湿度' },
      { key: 'showWind', label: '风速' },
    ],
  },
  { key: 'injectBattery', label: '电量', children: [{ key: 'showCharging', label: '充电状态' }] },
  {
    key: 'injectDevice',
    label: '设备',
    children: [
      { key: 'showDeviceName', label: '设备名称' },
      { key: 'showDeviceModel', label: '设备型号' },
      { key: 'showDevicePlatform', label: '平台' },
    ],
  },
  { key: 'showStatus', label: '状态栏天气' },
]

export const REFRESH_STEPS = [15, 30, 60, 120] as const

/** The value after `current` in `values`, wrapping; an unlisted value moves to the first. */
export function cycle<T>(values: readonly T[], current: T): T {
  const at = values.indexOf(current)
  return values[(at + 1) % values.length] ?? current
}

/** The next refresh step above `minutes`, wrapping to the shortest. */
export function nextRefresh(minutes: number): number {
  return REFRESH_STEPS.find(step => step > minutes) ?? REFRESH_STEPS[0]
}
