export type Match = { name: string; description: string }

declare module 'claude-code' {
  interface PluginState {
    'hanguel-fix': { matches: Match[] }
  }
}
