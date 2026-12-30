type Platform = NodeJS.Platform

export interface LoginItemApp {
  setLoginItemSettings(settings: { openAtLogin: boolean }): void
}

export interface UpdateManager {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowDowngrade: boolean
  allowPrerelease: boolean
  on(event: 'error', listener: (error: Error) => void): unknown
  checkForUpdates(): Promise<unknown>
}

const configuredUpdaters = new WeakSet<object>()

export function configureWindowsLogin(app: LoginItemApp, isPackaged: boolean, platform: Platform): void {
  if (isPackaged && platform === 'win32') app.setLoginItemSettings({ openAtLogin: true })
}

/** One background check at startup; electron-updater deduplicates an in-flight check/download. */
export function configureAutoUpdates(updater: UpdateManager, isPackaged: boolean, platform: Platform): void {
  if (!isPackaged || platform !== 'win32' || configuredUpdaters.has(updater)) return
  configuredUpdaters.add(updater)
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true
  updater.allowDowngrade = false
  updater.allowPrerelease = false
  updater.on('error', (error) => console.warn('[updater] Atualização não concluída:', error.message))
  void updater.checkForUpdates().catch((error: unknown) => {
    console.warn('[updater] Não foi possível verificar atualizações:', error instanceof Error ? error.message : error)
  })
}
