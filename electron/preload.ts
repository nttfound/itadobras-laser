import { contextBridge, ipcRenderer } from 'electron'

type AttachmentInfo = { id: string; name: string; ext: string; size: number; createdAt: number; expiresAt: number; storedName: string }
type DownloadResult = { ok: true } | { ok: false; canceled: true } | { ok: false; error: string }

// Única superfície exposta ao renderer: sem acesso direto ao Node.js nem ao sistema de arquivos.
contextBridge.exposeInMainWorld('vcm', {
  authSession: {
    get: (): Promise<string | null> => ipcRenderer.invoke('auth-session:get'),
    set: (value: string | null): Promise<boolean> => ipcRenderer.invoke('auth-session:set', value)
  },
  getAppInfo: (): Promise<{ version: string; platform: string }> => ipcRenderer.invoke('app:info'),
  setNotificationCount: (count: number): void => ipcRenderer.send('notifications:set-count', count),
  attachments: {
    list: (): Promise<AttachmentInfo[]> => ipcRenderer.invoke('attachments:list'),
    add: (): Promise<{ added: AttachmentInfo[]; rejected: string[] }> => ipcRenderer.invoke('attachments:add'),
    download: (id: string): Promise<DownloadResult> => ipcRenderer.invoke('attachments:download', id),
    remove: (id: string): Promise<boolean> => ipcRenderer.invoke('attachments:remove', id)
  },
  cloud: {
    status: (): Promise<{ configured: boolean }> => ipcRenderer.invoke('cloud:status'),
    upload: (bytes: Uint8Array, opts: { kind: 'clientes' | 'pessoas' | 'outros'; ownerId: string; accessToken: string }) => ipcRenderer.invoke('cloud:upload', bytes, opts),
    migrate: (legacyId: string, ownerId: string, accessToken: string) => ipcRenderer.invoke('cloud:migrate', legacyId, ownerId, accessToken),
    onProgress: (cb: (pct: number) => void): (() => void) => {
      const h = (_e: unknown, pct: number) => cb(pct)
      ipcRenderer.on('cloud:progress', h)
      return () => ipcRenderer.removeListener('cloud:progress', h)
    }
  },
  readClipboardImage: (): Promise<Uint8Array | null> => ipcRenderer.invoke('clipboard:readImage')
})
