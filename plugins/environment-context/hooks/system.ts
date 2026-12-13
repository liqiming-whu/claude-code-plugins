// Device, battery and time zone from the host. DSH read the device through
// Windows CIM and the battery through the browser's Battery Status API; with
// no browser here, one PowerShell call reads all three from CIM and .NET on
// Windows, and pmset, scutil and sysctl read the battery and device on macOS.
import { sanitizeInline } from './settings'

export type SystemInfo = {
  device: { name: string; model: string; platform: string }
  /** null: the machine reports no battery (a desktop) or it could not be read. */
  battery: { percentage: number; charging: boolean } | null
  /** Windows time zone id (`China Standard Time`), or '' when unknown. */
  timeZoneName: string
  /** Minutes east of UTC right now, daylight saving included. */
  utcOffsetMinutes: number
}

export const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'

export const SYSTEM_SCRIPT = [
  '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
  "$ErrorActionPreference = 'Stop'",
  '$cs = Get-CimInstance Win32_ComputerSystem',
  '$os = Get-CimInstance Win32_OperatingSystem',
  '$bat = @(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue) | Select-Object -First 1',
  '$tz = [System.TimeZoneInfo]::Local',
  '$battery = $null',
  'if ($bat) { $battery = [pscustomobject]@{ percentage = $bat.EstimatedChargeRemaining; status = $bat.BatteryStatus } }',
  '[pscustomobject]@{ name = $env:COMPUTERNAME; manufacturer = $cs.Manufacturer; model = $cs.Model; platform = $os.Caption; battery = $battery; timeZone = $tz.Id; utcOffsetMinutes = [int]$tz.GetUtcOffset([DateTime]::Now).TotalMinutes } | ConvertTo-Json -Compress',
].join('\n')

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** PowerShell's -EncodedCommand takes base64 of UTF-16LE; the module has no Buffer. */
export function encodePowerShell(script: string): string {
  const bytes: number[] = []
  for (let i = 0; i < script.length; i++) {
    const code = script.charCodeAt(i)
    bytes.push(code & 0xff, code >> 8)
  }
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0, b = bytes[i + 1], c = bytes[i + 2]
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    out += BASE64[(n >> 18) & 63]! + BASE64[(n >> 12) & 63]!
    out += b === undefined ? '=' : BASE64[(n >> 6) & 63]!
    out += c === undefined ? '=' : BASE64[n & 63]!
  }
  return out
}

/**
 * Win32_Battery.BatteryStatus: 1 discharging, 2 on AC, 3 fully charged,
 * 4 low, 5 critical, 6-9 charging, 10 undefined, 11 partially charged.
 * Plugged in reads as charging, as the browser API DSH used reported it.
 */
export function isCharging(status: unknown): boolean {
  return [2, 3, 6, 7, 8, 9].includes(Number(status))
}

/** macOS tools, by absolute path: `process.run` takes no shell and no PATH lookup is assumed. */
export const PMSET = '/usr/bin/pmset'
export const SCUTIL = '/usr/sbin/scutil'
export const SYSCTL = '/usr/sbin/sysctl'

/**
 * `pmset -g batt` on macOS. Only the `InternalBattery` line counts: a UPS is
 * not the machine's battery, and a desktop Mac lists none (null). Plugged in
 * reads as charging, as on Windows, held at 80% by optimized charging included.
 */
export function parsePmset(text: string): SystemInfo['battery'] {
  const line = text.split('\n').find(row => row.includes('InternalBattery'))
  const percent = line?.match(/(\d{1,3})%/)
  if (!line || !percent) return null
  const pluggedIn = /drawing from 'AC Power'/i.test(text) || /;\s*(charging|charged|finishing charge|AC attached)\b/i.test(line)
  return { percentage: Math.min(100, Number(percent[1])), charging: pluggedIn }
}

export function parseSystemJson(text: string): SystemInfo {
  const raw = JSON.parse(text.trim() || '{}') as Record<string, any>
  const model = [...new Set([raw.manufacturer, raw.model].map(v => sanitizeInline(v, 80)).filter(Boolean))].join(' ')
  const percentage = Number(raw.battery?.percentage)
  const offset = Number(raw.utcOffsetMinutes)
  return {
    device: {
      name: sanitizeInline(raw.name, 80),
      model,
      platform: sanitizeInline(raw.platform, 80) || 'Windows',
    },
    battery: raw.battery && Number.isFinite(percentage)
      ? { percentage: Math.max(0, Math.min(100, percentage)), charging: isCharging(raw.battery.status) }
      : null,
    timeZoneName: sanitizeInline(raw.timeZone, 80),
    utcOffsetMinutes: Number.isFinite(offset) ? offset : -new Date().getTimezoneOffset(),
  }
}
