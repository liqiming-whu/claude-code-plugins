// The persona-hub values in $.state that drawings read.
export type PersonaHubStatus = string | null
/** Which reference image the panel's avatar shows. */
export type PersonaHubAvatarVariant = 'realistic' | 'secondary'
/** The usage figures the status line and the panel draw, as the engine last measured them. */
export type PersonaHubUsage = {
  context?: { percent?: number; tokens?: number; window?: number }
  rateLimits?: readonly { kind: string; percentUsed: number; resetsAt?: string }[]
  cost?: { usd: number }
  promptCache?: { isWarm: boolean; expiresAt?: number }
}
/** The panel's session figures: the last usage reading and the main loop's last cache hit share. */
export type PersonaHubStats = { usage: PersonaHubUsage | null; cacheHit: number | null }

declare module 'claude-code' {
  interface PluginState {
    'persona-hub': {
      /** The persona segment of the status line, or a pending switch. */
      status: PersonaHubStatus
      /** The usage segment: rate-limit windows, context fill and cache hits. */
      quota: PersonaHubStatus
      /** The persona the panel's card shows; null follows the one set. */
      preview: string | null
      /** The reference image the panel's avatar shows. */
      variant: PersonaHubAvatarVariant
      /** The panel's session figures. */
      stats: PersonaHubStats | null
      /** Bumped whenever the set persona or the conversation's persona changes, so the panel redraws. */
      revision: number
    }
  }
}
