import { describe, expect, it, vi } from 'vitest'
import { configureAutoUpdates, configureWindowsLogin, type UpdateManager } from './startup'

describe('Windows startup', () => {
  it('enables login launch only for packaged Windows builds', () => {
    const app = { setLoginItemSettings: vi.fn() }
    configureWindowsLogin(app, false, 'win32')
    configureWindowsLogin(app, true, 'darwin')
    expect(app.setLoginItemSettings).not.toHaveBeenCalled()
    configureWindowsLogin(app, true, 'win32')
    expect(app.setLoginItemSettings).toHaveBeenCalledOnce()
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true })
  })
})

describe('automatic updates', () => {
  it('checks once on packaged Windows, downloads automatically, installs on quit, and rejects downgrades', () => {
    const updater = {
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowDowngrade: true,
      allowPrerelease: true,
      on: vi.fn(),
      checkForUpdates: vi.fn(async () => ({}))
    }
    configureAutoUpdates(updater as unknown as UpdateManager, false, 'win32')
    configureAutoUpdates(updater as unknown as UpdateManager, true, 'darwin')
    expect(updater.checkForUpdates).not.toHaveBeenCalled()

    configureAutoUpdates(updater as unknown as UpdateManager, true, 'win32')
    configureAutoUpdates(updater as unknown as UpdateManager, true, 'win32')
    expect(updater).toMatchObject({ autoDownload: true, autoInstallOnAppQuit: true, allowDowngrade: false, allowPrerelease: false })
    expect(updater.checkForUpdates).toHaveBeenCalledOnce()
    expect(updater.on).toHaveBeenCalledOnce()
  })
})
