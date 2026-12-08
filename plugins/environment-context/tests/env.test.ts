import { describe, expect, test } from 'claude-code/testing'

import { parseEnvCommand } from '../hooks/commands'
import { appendSegment, displayWidth, formatEnvironment, formatLocalTime, formatStatus, formatUtcOffset, type EnvironmentState } from '../hooks/format'
import { DEFAULT_SETTINGS, cycle, nextRefresh, normalizeSettings } from '../hooks/settings'
import { encodePowerShell, isCharging, parseSystemJson } from '../hooks/system'
import { degreesToDirection, wttrCondition } from '../hooks/weather'

// 2026-08-19 09:36:49 UTC, a Wednesday: 17:36:49 at UTC+8.
const NOW = Date.UTC(2026, 7, 19, 9, 36, 49)

const STATE: EnvironmentState = {
  system: {
    device: { name: 'DESK-01', model: 'LENOVO 21AB', platform: 'Microsoft Windows 11 Pro' },
    battery: { percentage: 100, charging: true },
    timeZoneName: 'China Standard Time',
    utcOffsetMinutes: 480,
  },
  location: { label: '武汉 / 湖北', city: '武汉', latitude: 30.58, longitude: 114.27, timeZone: 'Asia/Shanghai' },
  weather: {
    condition: '小毛毛雨', temperature: 34.4, feelsLike: 38.7, humidity: 52, windSpeed: 8.2,
    windDirection: '东北', source: 'Open-Meteo', fallbackErrors: [],
  },
  weatherFetchedAt: NOW - 60_000,
  weatherError: '',
}

describe('formatEnvironment', () => {
  test('renders the Chinese block DSH rendered', () => {
    expect(formatEnvironment(STATE, DEFAULT_SETTINGS, NOW)).toBe([
      '【现实环境信息】',
      '当前时间：2026年8月19日 17:36:49',
      '时区：UTC+08:00（China Standard Time）',
      '星期：星期三',
      '地点：武汉 / 湖北',
      '天气：小毛毛雨',
      '温度：34.4°C（体感：38.7°C）',
      '湿度：52%',
      '风速：8.2 km/h 东北',
      '电量：100%',
      '充电状态：充电中',
      '设备信息：',
      '设备名称：DESK-01',
      '设备型号：LENOVO 21AB',
      '平台：Microsoft Windows 11 Pro',
    ].join('\n'))
  })

  test('renders English when the language is en', () => {
    const text = formatEnvironment(STATE, { ...DEFAULT_SETTINGS, language: 'en' }, NOW)
    expect(text.split('\n').slice(0, 4)).toEqual([
      '[Current environment]',
      'Local time: Aug 19, 2026, 5:36:49 PM',
      'Time zone: UTC+08:00 (China Standard Time)',
      'Weekday: Wednesday',
    ])
  })

  test('is empty when disabled, and honours single switches', () => {
    expect(formatEnvironment(STATE, { ...DEFAULT_SETTINGS, enabled: false }, NOW)).toBe('')
    const text = formatEnvironment(STATE, { ...DEFAULT_SETTINGS, injectDevice: false, injectBattery: false, showWind: false }, NOW)
    expect(text).not.toContain('设备信息')
    expect(text).not.toContain('电量')
    expect(text).not.toContain('风速')
  })

  test('marks a weather whose refresh failed as stale', () => {
    const text = formatEnvironment({ ...STATE, weatherError: 'timeout' }, DEFAULT_SETTINGS, NOW)
    expect(text).toContain('数据状态：天气使用旧缓存（采集于 2026-08-19 17:35）')
  })

  test('says unavailable instead of inventing values', () => {
    const empty: EnvironmentState = { system: null, location: null, weather: null, weatherFetchedAt: 0, weatherError: 'x' }
    const text = formatEnvironment(empty, { ...DEFAULT_SETTINGS, injectTime: false, injectTimezone: false, injectWeekday: false }, NOW)
    expect(text).toContain('地点：暂不可用')
    expect(text).toContain('天气：暂不可用')
    expect(text).toContain('电量：暂不可用')
    expect(text).not.toContain('温度')
  })

  test('the custom device name wins', () => {
    expect(formatEnvironment(STATE, { ...DEFAULT_SETTINGS, customDeviceName: '小本本' }, NOW)).toContain('设备名称：小本本')
  })
})

describe('time helpers', () => {
  test('offsets and twelve-hour clock', () => {
    expect(formatUtcOffset(480)).toBe('UTC+08:00')
    expect(formatUtcOffset(-210)).toBe('UTC-03:30')
    expect(formatLocalTime(Date.UTC(2026, 0, 1, 4, 5, 6), 0, 'en')).toBe('Jan 1, 2026, 4:05:06 AM')
    expect(formatLocalTime(Date.UTC(2026, 0, 1, 12, 0, 0), 0, 'en')).toBe('Jan 1, 2026, 12:00:00 PM')
  })
})

describe('status line', () => {
  test('shows place, condition and temperature', () => {
    expect(formatStatus(STATE, DEFAULT_SETTINGS, NOW)).toBe('🌧️ 武汉 · 小毛毛雨 34.4°C')
    expect(formatStatus(STATE, { ...DEFAULT_SETTINGS, showStatus: false }, NOW)).toBeUndefined()
  })
})

describe('/env arguments', () => {
  test('parses the common forms', () => {
    expect(parseEnvCommand('')).toEqual({ kind: 'status' })
    expect(parseEnvCommand('city 上海')).toMatchObject({ kind: 'set', patch: { city: '上海' } })
    expect(parseEnvCommand('show 电量 off')).toMatchObject({ kind: 'set', patch: { injectBattery: false } })
    expect(parseEnvCommand('show wind on')).toMatchObject({ kind: 'set', patch: { showWind: true } })
    expect(parseEnvCommand('refresh 3')).toMatchObject({ kind: 'error' })
    expect(parseEnvCommand('provider wttr.in')).toMatchObject({ kind: 'set', patch: { weatherProvider: 'wttr.in' } })
    expect(parseEnvCommand('lang en')).toMatchObject({ kind: 'set', patch: { language: 'en' } })
    expect(parseEnvCommand('bogus')).toMatchObject({ kind: 'error' })
  })

  test('stored settings are validated', () => {
    const s = normalizeSettings({ city: '  ', weatherRefreshMinutes: 999, weatherProvider: 'nope', injectTime: 'yes', language: 'en' })
    expect(s.city).toBe('武汉')
    expect(s.weatherRefreshMinutes).toBe(180)
    expect(s.weatherProvider).toBe('auto')
    expect(s.injectTime).toBe(true)
    expect(s.language).toBe('en')
  })
})

describe('system and weather helpers', () => {
  test('encodes PowerShell commands as base64 UTF-16LE', () => {
    expect(encodePowerShell('ab')).toBe('YQBiAA==')
    expect(encodePowerShell('[Console]::OutputEncoding')).toBe('WwBDAG8AbgBzAG8AbABlAF0AOgA6AE8AdQB0AHAAdQB0AEUAbgBjAG8AZABpAG4AZwA=')
  })

  test('parses the PowerShell report', () => {
    const info = parseSystemJson('{"name":"PC","manufacturer":"LENOVO","model":"21AB","platform":"Microsoft Windows 11","battery":{"percentage":95,"status":1},"timeZone":"Taipei Standard Time","utcOffsetMinutes":480}')
    expect(info.device).toEqual({ name: 'PC', model: 'LENOVO 21AB', platform: 'Microsoft Windows 11' })
    expect(info.battery).toEqual({ percentage: 95, charging: false })
    expect(info.utcOffsetMinutes).toBe(480)
    expect(parseSystemJson('{"name":"PC","battery":null,"utcOffsetMinutes":0}').battery).toBeNull()
    expect(isCharging(2)).toBe(true)
    expect(isCharging(1)).toBe(false)
  })

  test('wind direction and wttr conditions', () => {
    expect(degreesToDirection(45, 'zh')).toBe('东北')
    expect(degreesToDirection(350, 'en')).toBe('N')
    expect(wttrCondition('', 296, 'Light rain', 'zh')).toBe('小雨')
    expect(wttrCondition('', 296, 'Light rain', 'en')).toBe('Light rain')
  })
})

describe('settings dialog and status line helpers', () => {
  test('choices cycle and the refresh period steps up, wrapping', () => {
    expect(cycle(['zh', 'en'], 'zh')).toBe('en')
    expect(cycle(['zh', 'en'], 'en')).toBe('zh')
    expect(nextRefresh(30)).toBe(60)
    expect(nextRefresh(45)).toBe(60)
    expect(nextRefresh(120)).toBe(15)
    expect(nextRefresh(180)).toBe(15)
  })

  test('the weather segment joins the line while it fits', () => {
    expect(displayWidth('🌧️ 武汉 · 小雨 18.2°C')).toBe(21)
    expect(appendSegment(undefined, '☀️ 武汉')).toBe('☀️ 武汉')
    expect(appendSegment('main', '☀️ 武汉', 20)).toBe('main  │  ☀️ 武汉')
    expect(appendSegment('main', '☀️ 武汉', 10)).toBe('main\n☀️ 武汉')
  })
})
