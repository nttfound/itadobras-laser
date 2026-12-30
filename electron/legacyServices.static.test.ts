// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const mainPath = fileURLToPath(new URL('./main.ts', import.meta.url))
const mainSource = readFileSync(mainPath, 'utf8')
const preloadPath = fileURLToPath(new URL('./preload.ts', import.meta.url))
const preloadSource = readFileSync(preloadPath, 'utf8')
const chatHookPath = fileURLToPath(new URL('../src/hooks/useChat.ts', import.meta.url))
const chatHookSource = readFileSync(chatHookPath, 'utf8')

describe('Electron does not start legacy local services', () => {
  it('keeps the active chat on Supabase and does not register or start ChatService', () => {
    expect(chatHookSource).toContain("from('messages')")
    expect(mainSource).not.toMatch(/ChatService|chat\.start\s*\(|chat\.stop\s*\(|ipcMain\.handle\(['"]chat:/)
    expect(preloadSource).not.toMatch(/chat:|chat:event/)
  })

  it('does not start local attachment sweeping or a background reaper', () => {
    expect(mainSource).not.toMatch(/attachments\.sweep\s*\(|setInterval\([^\n]*sweep|startReaper\s*\(|attachmentReaper\.js/)
    // Local attachment IPC remains available; only automatic legacy cleanup is disabled.
    expect(mainSource).toContain("ipcMain.handle('attachments:list'")
    expect(mainSource).toContain("ipcMain.handle('attachments:add'")
    expect(mainSource).toContain("ipcMain.handle('attachments:download'")
    expect(mainSource).toContain("ipcMain.handle('attachments:remove'")
  })

  it('keeps normal Electron quit handling without legacy service shutdown hooks', () => {
    expect(mainSource).toContain("app.on('will-quit'")
    expect(mainSource).toContain("app.on('window-all-closed'")
    expect(mainSource).not.toMatch(/chat\.stop\s*\(|pendingCountSync\s*\(/)
  })
})
