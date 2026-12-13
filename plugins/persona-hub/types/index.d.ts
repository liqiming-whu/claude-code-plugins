// The persona-hub values in $.state that drawings read.
export type PersonaHubStatus = string | null
/** Which reference image the panel's avatar shows. */
export type PersonaHubAvatarVariant = 'realistic' | 'secondary'

declare module 'claude-code' {
  interface PluginState {
    'persona-hub': {
      /** The persona segment of the status line, or a pending switch. */
      status: PersonaHubStatus
      /** The usage segment: rate-limit windows, context fill and cache hits. */
      quota: PersonaHubStatus
    }
  }
}
