// Weather and geocoding providers, ported from dsh-environment-context
// (src/client/weather.js, MIT). Differences from the DSH version:
// - manual city only: there is no browser here, so no Geolocation and no
//   reverse geocoding;
// - every request goes through the injected `requestJson`, which the hooks
//   module backs with `$.http.fetch` (the module has no network of its own).
import type { Language, WeatherProvider } from './settings'
import { sanitizeInline } from './settings'

export type RequestJson = (url: URL, options?: { timeoutMs?: number }) => Promise<unknown>

export type LocationInfo = {
  label: string
  city: string
  latitude: number
  longitude: number
  timeZone: string
}

export type WeatherInfo = {
  condition: string
  temperature: number | null
  feelsLike: number | null
  humidity: number | null
  windSpeed: number | null
  windDirection: string
  source: string
  fallbackErrors: string[]
}

const WEATHER_PROVIDER_ORDER = ['open-meteo', 'met-norway', 'wttr.in'] as const

const WMO_CONDITIONS_ZH: Record<number, string> = {
  0: '晴', 1: '大部晴朗', 2: '局部多云', 3: '阴', 45: '雾', 48: '雾凇',
  51: '小毛毛雨', 53: '中等毛毛雨', 55: '浓毛毛雨', 56: '轻微冻毛毛雨', 57: '强冻毛毛雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '轻微冻雨', 67: '强冻雨',
  71: '小雪', 73: '中雪', 75: '大雪', 77: '米雪', 80: '小阵雨', 81: '中阵雨',
  82: '强阵雨', 85: '小阵雪', 86: '强阵雪', 95: '雷暴', 96: '雷暴伴小冰雹', 99: '雷暴伴强冰雹',
}
const WMO_CONDITIONS_EN: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog',
  51: 'Light drizzle', 53: 'Moderate drizzle', 55: 'Dense drizzle', 56: 'Light freezing drizzle', 57: 'Heavy freezing drizzle',
  61: 'Light rain', 63: 'Moderate rain', 65: 'Heavy rain', 66: 'Light freezing rain', 67: 'Heavy freezing rain',
  71: 'Light snow', 73: 'Moderate snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light rain showers', 81: 'Moderate rain showers',
  82: 'Heavy rain showers', 85: 'Light snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with light hail', 99: 'Thunderstorm with heavy hail',
}

// World Weather Online weatherCode values used by wttr.in, including the extended code 149.
const WTTR_WEATHER_CODES_ZH: Record<number, string> = {
  113: '晴', 116: '局部多云', 119: '多云', 122: '阴', 143: '薄雾', 149: '烟霾',
  176: '局部可能有雨', 179: '局部可能有雪', 182: '局部可能有雨夹雪', 185: '局部可能有冻毛毛雨',
  200: '局部可能有雷暴', 227: '风吹雪', 230: '暴雪', 248: '有雾', 260: '冻雾',
  263: '局部毛毛雨', 266: '小毛毛雨', 281: '冻毛毛雨', 284: '强冻毛毛雨',
  293: '局部小雨', 296: '小雨', 299: '间歇性中雨', 302: '中雨', 305: '间歇性大雨', 308: '大雨',
  311: '小冻雨', 314: '中到大冻雨', 317: '小雨夹雪', 320: '中到大雨夹雪',
  323: '局部小雪', 326: '小雪', 329: '局部中雪', 332: '中雪', 335: '局部大雪', 338: '大雪',
  350: '冰粒', 353: '小阵雨', 356: '中到大阵雨', 359: '暴雨',
  362: '小雨夹雪阵雨', 365: '中到大雨夹雪阵雨', 368: '小阵雪', 371: '中到大阵雪',
  374: '小冰粒阵雨', 377: '中到大冰粒阵雨', 386: '局部小雨伴雷电',
  389: '中到大雨伴雷电', 392: '局部小雪伴雷电', 395: '中到大雪伴雷电',
}

const MET_CONDITIONS_ZH: Record<string, string> = {
  clearsky: '晴', cloudy: '多云', fair: '晴间多云', fog: '雾',
  heavyrain: '大雨', heavyrainandthunder: '大雨伴雷暴', heavyrainshowers: '强阵雨',
  heavyrainshowersandthunder: '强阵雨伴雷暴', heavysleet: '大雨夹雪', heavysleetandthunder: '大雨夹雪伴雷暴',
  heavysleetshowers: '强雨夹雪阵雨', heavysleetshowersandthunder: '强雨夹雪阵雨伴雷暴',
  heavysnow: '大雪', heavysnowandthunder: '大雪伴雷暴', heavysnowshowers: '强阵雪',
  heavysnowshowersandthunder: '强阵雪伴雷暴', lightrain: '小雨', lightrainandthunder: '小雨伴雷暴',
  lightrainshowers: '小阵雨', lightrainshowersandthunder: '小阵雨伴雷暴', lightsleet: '小雨夹雪',
  lightsleetandthunder: '小雨夹雪伴雷暴', lightsleetshowers: '小雨夹雪阵雨', lightsnow: '小雪',
  lightsnowandthunder: '小雪伴雷暴', lightsnowshowers: '小阵雪', partlycloudy: '局部多云',
  rain: '雨', rainandthunder: '雨伴雷暴', rainshowers: '阵雨', rainshowersandthunder: '阵雨伴雷暴',
  sleet: '雨夹雪', sleetandthunder: '雨夹雪伴雷暴', sleetshowers: '雨夹雪阵雨',
  sleetshowersandthunder: '雨夹雪阵雨伴雷暴', snow: '雪', snowandthunder: '雪伴雷暴',
  snowshowers: '阵雪', snowshowersandthunder: '阵雪伴雷暴',
}
const MET_CONDITIONS_EN: Record<string, string> = {
  clearsky: 'Clear sky', cloudy: 'Cloudy', fair: 'Fair', fog: 'Fog', heavyrain: 'Heavy rain',
  heavyrainandthunder: 'Heavy rain and thunder', heavyrainshowers: 'Heavy rain showers', heavyrainshowersandthunder: 'Heavy rain showers and thunder',
  heavysleet: 'Heavy sleet', heavysleetandthunder: 'Heavy sleet and thunder', heavysleetshowers: 'Heavy sleet showers', heavysleetshowersandthunder: 'Heavy sleet showers and thunder',
  heavysnow: 'Heavy snow', heavysnowandthunder: 'Heavy snow and thunder', heavysnowshowers: 'Heavy snow showers', heavysnowshowersandthunder: 'Heavy snow showers and thunder',
  lightrain: 'Light rain', lightrainandthunder: 'Light rain and thunder', lightrainshowers: 'Light rain showers', lightrainshowersandthunder: 'Light rain showers and thunder',
  lightsleet: 'Light sleet', lightsleetandthunder: 'Light sleet and thunder', lightsleetshowers: 'Light sleet showers', lightsnow: 'Light snow',
  lightsnowandthunder: 'Light snow and thunder', lightsnowshowers: 'Light snow showers', partlycloudy: 'Partly cloudy', rain: 'Rain', rainandthunder: 'Rain and thunder',
  rainshowers: 'Rain showers', rainshowersandthunder: 'Rain showers and thunder', sleet: 'Sleet', sleetandthunder: 'Sleet and thunder',
  sleetshowers: 'Sleet showers', sleetshowersandthunder: 'Sleet showers and thunder', snow: 'Snow', snowandthunder: 'Snow and thunder',
  snowshowers: 'Snow showers', snowshowersandthunder: 'Snow showers and thunder',
}

export function safeError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error || 'unknown error')
  return text.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 240)
}

export function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function requireCoordinate(value: unknown, minimum: number, maximum: number, name: string): number {
  const number = finiteNumber(value)
  if (number === null || number < minimum || number > maximum) throw new Error(`${name} out of range`)
  return number
}

const record = (value: unknown): Record<string, any> => (value && typeof value === 'object' ? value as Record<string, any> : {})

export function degreesToDirection(degrees: unknown, language: Language): string {
  const value = finiteNumber(degrees)
  if (value === null) return ''
  const directions = language === 'zh'
    ? ['北', '东北', '东', '东南', '南', '西南', '西', '西北']
    : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return directions[Math.round((((value % 360) + 360) % 360) / 45) % 8] ?? ''
}

export async function geocodeCity(name: string, language: Language, requestJson: RequestJson): Promise<LocationInfo> {
  const city = sanitizeInline(name, 80)
  if (!city) throw new Error(language === 'zh' ? '手动地点不能为空' : 'The city is empty')
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', city)
  url.searchParams.set('count', '1')
  url.searchParams.set('language', language)
  url.searchParams.set('format', 'json')
  const data = record(await requestJson(url, { timeoutMs: 8_000 }))
  const result = record(Array.isArray(data.results) ? data.results[0] : undefined)
  if (!Object.keys(result).length) throw new Error(language === 'zh' ? `找不到地点“${city}”` : `No place called "${city}"`)
  const latitude = requireCoordinate(result.latitude, -90, 90, 'latitude')
  const longitude = requireCoordinate(result.longitude, -180, 180, 'longitude')
  const parts = [...new Set([result.name, result.admin1, result.country].map(part => sanitizeInline(part, 80)).filter(Boolean))]
  return {
    latitude,
    longitude,
    label: parts.join(' / ') || city,
    city: sanitizeInline(result.name, 80) || city,
    timeZone: sanitizeInline(result.timezone, 80),
  }
}

async function fetchOpenMeteo(location: LocationInfo, language: Language, requestJson: RequestJson): Promise<WeatherInfo> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', location.latitude.toFixed(6))
  url.searchParams.set('longitude', location.longitude.toFixed(6))
  url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m')
  url.searchParams.set('temperature_unit', 'celsius')
  url.searchParams.set('wind_speed_unit', 'kmh')
  url.searchParams.set('timezone', 'auto')
  const current = record(record(await requestJson(url)).current)
  if (!Object.keys(current).length) throw new Error('Open-Meteo returned no current weather')
  const code = Number(current.weather_code)
  return {
    condition: (language === 'zh' ? WMO_CONDITIONS_ZH : WMO_CONDITIONS_EN)[code] ?? (language === 'zh' ? `天气代码 ${code}` : `Weather code ${code}`),
    temperature: finiteNumber(current.temperature_2m),
    feelsLike: finiteNumber(current.apparent_temperature),
    humidity: finiteNumber(current.relative_humidity_2m),
    windSpeed: finiteNumber(current.wind_speed_10m),
    windDirection: degreesToDirection(current.wind_direction_10m, language),
    source: 'Open-Meteo',
    fallbackErrors: [],
  }
}

function metCondition(symbolCode: unknown, language: Language): string {
  const base = sanitizeInline(symbolCode, 80).replace(/_(day|night|polartwilight)$/, '')
  return (language === 'zh' ? MET_CONDITIONS_ZH : MET_CONDITIONS_EN)[base] ?? (base || (language === 'zh' ? '未知' : 'Unknown'))
}

async function fetchMetNorway(location: LocationInfo, language: Language, requestJson: RequestJson): Promise<WeatherInfo> {
  const url = new URL('https://api.met.no/weatherapi/locationforecast/2.0/complete')
  url.searchParams.set('lat', location.latitude.toFixed(4))
  url.searchParams.set('lon', location.longitude.toFixed(4))
  const series = record(record(record(await requestJson(url)).properties).timeseries?.[0])
  if (!Object.keys(series).length) throw new Error('MET Norway returned no current weather')
  const details = record(record(record(series.data).instant).details)
  const summary = record(record(record(series.data).next_1_hours).summary ?? record(record(series.data).next_6_hours).summary)
  const wind = finiteNumber(details.wind_speed)
  return {
    condition: metCondition(summary.symbol_code, language),
    temperature: finiteNumber(details.air_temperature),
    feelsLike: null,
    humidity: finiteNumber(details.relative_humidity),
    windSpeed: wind === null ? null : wind * 3.6,
    windDirection: degreesToDirection(details.wind_from_direction, language),
    source: 'MET Norway',
    fallbackErrors: [],
  }
}

export function wttrCondition(localized: string, weatherCode: unknown, english: string, language: Language): string {
  if (language !== 'zh') return english || localized || 'Unknown'
  if (localized && /[\u3400-\u9fff]/u.test(localized)) return localized
  return WTTR_WEATHER_CODES_ZH[Number(weatherCode)] ?? (english || localized || '未知')
}

async function fetchWttr(location: LocationInfo, language: Language, requestJson: RequestJson): Promise<WeatherInfo> {
  const url = new URL(`https://wttr.in/${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}`)
  url.searchParams.set('format', 'j1')
  if (language === 'zh') url.searchParams.set('lang', 'zh-cn')
  const current = record(record(await requestJson(url, { timeoutMs: 6_000 })).current_condition?.[0])
  if (!Object.keys(current).length) throw new Error('wttr.in returned no current weather')
  const localized = sanitizeInline(
    current['lang_zh-cn']?.[0]?.value ?? current.lang_zh?.[0]?.value ?? current.lang_xx?.[0]?.value,
    80,
  )
  const english = sanitizeInline(current.weatherDesc?.[0]?.value, 80)
  return {
    condition: wttrCondition(localized, current.weatherCode, english, language),
    temperature: finiteNumber(current.temp_C),
    feelsLike: finiteNumber(current.FeelsLikeC),
    humidity: finiteNumber(current.humidity),
    windSpeed: finiteNumber(current.windspeedKmph),
    windDirection: sanitizeInline(current.winddir16Point, 24),
    source: 'wttr.in',
    fallbackErrors: [],
  }
}

const LOADERS = { 'open-meteo': fetchOpenMeteo, 'met-norway': fetchMetNorway, 'wttr.in': fetchWttr } as const

/** `auto` tries Open-Meteo, MET Norway, then wttr.in; an explicit provider never switches. */
export async function fetchWeather(provider: WeatherProvider, location: LocationInfo, language: Language, requestJson: RequestJson): Promise<WeatherInfo> {
  if (provider !== 'auto') return LOADERS[provider](location, language, requestJson)
  const failures: string[] = []
  for (const candidate of WEATHER_PROVIDER_ORDER) {
    try {
      return { ...await LOADERS[candidate](location, language, requestJson), fallbackErrors: failures }
    } catch (error) {
      failures.push(`${candidate}: ${safeError(error)}`)
    }
  }
  throw new Error(language === 'zh' ? `所有天气提供方均失败：${failures.join('；')}` : `All weather providers failed: ${failures.join('; ')}`)
}
