import { describe, expect, it, vi } from 'vitest'
import { createNotificationDotPng, setTaskbarNotificationOverlay } from './notifications'

describe('taskbar notifications', () => {
  it('creates a valid 16 by 16 transparent PNG overlay', () => {
    const png = createNotificationDotPng()
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    expect(png.readUInt32BE(16)).toBe(16)
    expect(png.readUInt32BE(20)).toBe(16)
  })

  it('sets a dot for pending notifications and clears it at zero', () => {
    const image = { createFromBuffer: vi.fn(() => 'overlay') }
    const win = { setOverlayIcon: vi.fn() }
    setTaskbarNotificationOverlay(win, image, 3)
    expect(image.createFromBuffer).toHaveBeenCalledOnce()
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith('overlay', '3 notificação(ões) pendente(s)')
    setTaskbarNotificationOverlay(win, image, 0)
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith(null, 'Sem notificações pendentes')
  })
})
