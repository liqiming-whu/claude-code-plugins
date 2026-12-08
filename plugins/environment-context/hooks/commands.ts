// `/env` arguments → a settings change or an action. Pure, so tests cover it.
import type { EnvSettings, WeatherProvider } from './settings'
import { DEFAULT_SETTINGS, TOGGLES, WEATHER_PROVIDERS, sanitizeInline } from './settings'

export type EnvCommand =
  | { kind: 'status' }
  | { kind: 'help' }
  | { kind: 'test' }
  | { kind: 'set'; patch: Partial<EnvSettings>; message: string }
  | { kind: 'error'; message: string }

const ON = new Set(['on', 'true', 'yes', '1', '开', '开启', '打开'])
const OFF = new Set(['off', 'false', 'no', '0', '关', '关闭'])

export const HELP = [
  '/env                       打开设置面板（无法打开时同 /env status）',
  '/env status                查看当前设置与注入预览',
  '/env on | off              开启 / 关闭环境注入',
  '/env city <城市>           设置手动地点（例如 /env city 武汉）',
  '/env lang zh | en          注入语言',
  '/env provider <名称>       天气源：auto | open-meteo | met-norway | wttr.in',
  '/env refresh <分钟>        天气刷新间隔，5–180',
  '/env show <项目> on | off  单项开关，项目见下',
  '/env device-name [名称]    自定义设备名称，留空恢复系统名称',
  '/env test                  立即刷新并预览',
  '/env reset                 恢复默认设置',
  '',
  '项目：time 时间 · timezone 时区 · weekday 星期 · weather 天气 · location 地点 · condition 天气状况 ·',
  'temperature 温度 · feelslike 体感 · humidity 湿度 · wind 风速 · battery 电量 · charging 充电状态 ·',
  'device 设备 · devicename 设备名称 · devicemodel 设备型号 · platform 平台 · status 状态栏',
].join('\n')

export function parseEnvCommand(args: string): EnvCommand {
  const words = args.trim().split(/\s+/).filter(Boolean)
  const [verb = '', ...rest] = words
  const value = rest.join(' ')
  switch (verb.toLowerCase()) {
    case '':
    case 'status':
      return { kind: 'status' }
    case 'help':
    case '帮助':
      return { kind: 'help' }
    case 'test':
    case '测试':
      return { kind: 'test' }
    case 'on':
      return { kind: 'set', patch: { enabled: true }, message: '环境注入已开启，下一条消息起生效。' }
    case 'off':
      return { kind: 'set', patch: { enabled: false }, message: '环境注入已关闭，下一条消息起生效。' }
    case 'reset':
      return { kind: 'set', patch: { ...DEFAULT_SETTINGS }, message: '已恢复默认设置。' }
    case 'city': {
      const city = sanitizeInline(value, 80)
      if (!city) return { kind: 'error', message: '请给出城市名，例如 /env city 武汉' }
      return { kind: 'set', patch: { city }, message: `手动地点已设为“${city}”。` }
    }
    case 'lang': {
      const lang = value.toLowerCase()
      if (lang.startsWith('zh') || lang === '中文') return { kind: 'set', patch: { language: 'zh' }, message: '注入语言：中文。' }
      if (lang.startsWith('en') || lang === '英文') return { kind: 'set', patch: { language: 'en' }, message: 'Injection language: English.' }
      return { kind: 'error', message: '语言只支持 zh 或 en。' }
    }
    case 'provider': {
      const provider = value.toLowerCase() as WeatherProvider
      if (!WEATHER_PROVIDERS.includes(provider)) return { kind: 'error', message: `天气源只支持：${WEATHER_PROVIDERS.join(' | ')}` }
      return { kind: 'set', patch: { weatherProvider: provider }, message: `天气源：${provider}。` }
    }
    case 'refresh': {
      const minutes = Number(value)
      if (!Number.isFinite(minutes) || minutes < 5 || minutes > 180) return { kind: 'error', message: '刷新间隔需在 5–180 分钟之间。' }
      return { kind: 'set', patch: { weatherRefreshMinutes: Math.round(minutes) }, message: `天气每 ${Math.round(minutes)} 分钟刷新一次。` }
    }
    case 'show': {
      const [item = '', state = ''] = rest
      const key = TOGGLES[item.toLowerCase()]
      if (!key) return { kind: 'error', message: `没有“${item}”这一项。输入 /env help 查看可选项目。` }
      const flag = state.toLowerCase()
      if (!ON.has(flag) && !OFF.has(flag)) return { kind: 'error', message: '请用 on 或 off，例如 /env show 电量 off' }
      const on = ON.has(flag)
      return { kind: 'set', patch: { [key]: on } as Partial<EnvSettings>, message: `${item}：${on ? '开启' : '关闭'}。` }
    }
    case 'device-name':
    case 'devicename': {
      const name = sanitizeInline(value, 80)
      return { kind: 'set', patch: { customDeviceName: name }, message: name ? `设备名称显示为“${name}”。` : '设备名称恢复为系统名称。' }
    }
    default:
      return { kind: 'error', message: `不认识的子命令“${verb}”。\n\n${HELP}` }
  }
}
