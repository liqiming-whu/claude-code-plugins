// The environment-context values in $.state that drawings read.
export type EnvironmentStatus = string | null

/** What the /env dialog shows beside the settings: the last action's outcome. */
export type EnvironmentPanel = {
  /** Moves on every change, so the dialog redraws with the stored settings. */
  revision: number
  /** One line: saved, refreshing, the new weather or why it failed. */
  note: string
}

declare module 'claude-code' {
  interface PluginState {
    'environment-context': {
      /** The weather segment of the status line: place, condition, temperature. */
      status: EnvironmentStatus
      panel: EnvironmentPanel
    }
  }
}
