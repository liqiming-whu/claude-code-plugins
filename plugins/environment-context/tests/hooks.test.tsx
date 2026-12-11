import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const GEOCODE = JSON.stringify({ results: [{ name: '武汉', admin1: '湖北', country: '中国', latitude: 30.58, longitude: 114.27, timezone: 'Asia/Shanghai' }] })
const FORECAST = JSON.stringify({ current: { temperature_2m: 18.2, apparent_temperature: 17, relative_humidity_2m: 80, weather_code: 61, wind_speed_10m: 9, wind_direction_10m: 90 } })
const POWERSHELL = JSON.stringify({ name: 'PC', manufacturer: 'LENOVO', model: '21AB', platform: 'Microsoft Windows 11', battery: { percentage: 77, status: 1 }, timeZone: 'China Standard Time', utcOffsetMinutes: 480 })

const NOW = Date.UTC(2026, 11, 9, 9, 0, 0)

const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as const
const STATUS_LINE = {
  plugin: 'environment-context',
  surface: 'terminal',
  component: 'StatusLine',
  props: { text: 'main · opus', isManaged: false, isWorking: false, maxRows: 5, columns: 200 },
} as const
const DIALOG = {
  plugin: 'environment-context',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'env-settings',
  props: { title: '环境注入设置', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

/** The world beneath the plugin: Open-Meteo, PowerShell, a Windows machine, and the engine's status line. */
function world(on: On, urls: string[] = []) {
  on('http.fetch', (_, e) => {
    urls.push(e.url)
    const text = e.url.includes('geocoding') ? GEOCODE : FORECAST
    return { value: { status: 200, ok: true, headers: {}, text } }
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: POWERSHELL, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.machine', () => ({ value: { sysname: 'Windows_NT', release: '10.0', machine: 'x86_64', packageManagers: [], runtimes: [] } }))
  on('ui.render', { component: 'StatusLine' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.text ?? ''}</Text>
  })
}

test('a typed prompt carries the environment after it', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: NOW })
  const urls: string[] = []
  world(on, urls)

  let context: readonly string[] | undefined
  on('prompt.submit', (_, e) => {
    context = e.context
    return { text: e.text, context: e.context }
  })

  await $.prompt.submit({ text: '今天天气怎么样？', wait: false, origin: { kind: 'composer' } })

  expect(urls.some(u => u.startsWith('https://geocoding-api.open-meteo.com/'))).toBe(true)
  expect(urls.some(u => u.startsWith('https://api.open-meteo.com/'))).toBe(true)
  const block = context?.[0] ?? ''
  expect(block).toContain('【现实环境信息】')
  expect(block).toContain('天气：小雨')
  expect(block).toContain('温度：18.2°C（体感：17°C）')
  expect(block).toContain('电量：77%')
  expect(block).toContain('充电状态：未充电')
  expect(block).toContain('当前时间：2026年12月9日 17:00:00')
  expect(block).toContain('星期：星期三')
  // Off by default: the time zone, the place and the device.
  expect(block).not.toContain('时区')
  expect(block).not.toContain('地点')
  expect(block).not.toContain('设备信息')

  // The weather joins the status line after what the engine's own line holds.
  const ui = await $.ui.mount(STATUS_LINE)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('main · opus  │  🌧️ 武汉 · 小雨 18.2°C')
  await ui.unmount()
})

test('nothing is attached once /env off is stored', async ($, on) => {
  mock.store(on, { settings: { enabled: false } })
  mock.clock(on, { now: NOW })
  let context: readonly string[] | undefined = ['sentinel']
  on('prompt.submit', (_, e) => {
    context = e.context
    return { text: e.text, context: e.context }
  })
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  expect(context).toBeUndefined()
})

test('/env alone opens the settings dialog; its switches store and redraw', async ($, on) => {
  mock.store(on)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  const opened: string[] = []
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })

  const run = await $.command.run({ command: 'env', args: '', ...RUN })
  expect(run.text).toContain('↑↓')
  expect(opened).toEqual(['env-settings'])

  const ui = await $.ui.mount(DIALOG)
  expect((await ui.find({ key: 'injectBattery' }))?.text).toBe('[✓] 电量')
  expect((await ui.find({ key: 'showCharging' }))?.text).toBe('    [✓] 充电状态')

  // Turning a group off stores it and hides the switches beneath it.
  await ui.press({ key: 'injectBattery' })
  expect((await ui.find({ key: 'injectBattery' }))?.text).toBe('[ ] 电量')
  expect(await ui.find({ key: 'showCharging' })).toBeUndefined()

  await ui.press({ key: 'provider' })
  expect((await ui.find({ key: 'provider' }))?.text).toBe('    天气源：open-meteo')
  await ui.press({ key: 'refresh-minutes' })
  expect((await ui.find({ key: 'refresh-minutes' }))?.text).toBe('    刷新间隔：每 60 分钟')

  // A new city is stored and fetched; the note says what came back.
  await ui.input({ key: 'city', text: '  上海  ' })
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /已刷新/ }))?.text).toBe('已刷新：🌧️ 武汉 · 小雨 18.2°C')
  await ui.unmount()

  const status = await $.command.run({ command: 'env', args: 'status', ...RUN })
  expect(status.text).toContain('地点：上海 · 天气源：open-meteo · 每 60 分钟刷新')
  expect(status.text).not.toContain('电量：')
})

test('where no pane can open, /env alone answers in text', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: NOW })
  world(on)
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'headless' } }))
  const run = await $.command.run({ command: 'env', args: '', ...RUN })
  expect(run.text).toContain('状态：开启')
})

test('an expired weather is fetched again before the prompt goes, not left out', async ($, on) => {
  const old = NOW - 3 * 60 * 60_000
  mock.store(on, {
    weather: {
      key: 'zh|auto|武汉', locationKey: 'zh|武汉',
      location: { label: '武汉 / 湖北 / 中国', city: '武汉', latitude: 30.58, longitude: 114.27, timeZone: 'Asia/Shanghai' },
      weather: { condition: '晴', temperature: 30, feelsLike: 31, humidity: 40, windSpeed: 3, windDirection: '东', source: 'Open-Meteo', fallbackErrors: [] },
      weatherFetchedAt: old, weatherError: '', lastAttemptAt: old,
    },
  })
  mock.clock(on, { now: NOW })
  world(on)
  let context: readonly string[] | undefined
  on('prompt.submit', (_, e) => {
    context = e.context
    return { text: e.text, context: e.context }
  })
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  const block = context?.[0] ?? ''
  expect(block).toContain('天气：小雨')
  expect(block).not.toContain('数据状态')
})
