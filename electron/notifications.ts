import { deflateSync } from 'node:zlib'

export interface OverlayWindow {
  setOverlayIcon(image: unknown | null, description: string): void
}

export interface NativeImageFactory {
  createFromBuffer(buffer: Buffer): unknown
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const name = Buffer.from(type, 'ascii')
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length, 0)
  name.copy(chunk, 4)
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(Buffer.concat([name, data])), 8 + data.length)
  return chunk
}

/** 16×16 red dot for the Windows taskbar overlay; no image dependency or extra window. */
export function createNotificationDotPng(): Buffer {
  const size = 16
  const raw = Buffer.alloc(size * (1 + size * 4))
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4)
    raw[row] = 0 // PNG filter: None
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - 7.5, y - 7.5)
      const rgba = distance <= 7 ? [255, 255, 255, 255] : [0, 0, 0, 0]
      if (distance <= 5.8) rgba.splice(0, 4, 239, 68, 68, 255)
      const offset = row + 1 + x * 4
      raw.set(rgba, offset)
    }
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

export function setTaskbarNotificationOverlay(win: OverlayWindow, imageFactory: NativeImageFactory, count: number): void {
  if (!Number.isSafeInteger(count) || count < 0) return
  const overlay = count > 0 ? imageFactory.createFromBuffer(createNotificationDotPng()) : null
  win.setOverlayIcon(overlay, count > 0 ? `${count} notificação(ões) pendente(s)` : 'Sem notificações pendentes')
}
