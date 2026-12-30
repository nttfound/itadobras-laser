export {}
declare global {
  interface Window {
    vcm?: {
      getAppInfo: () => Promise<{ version: string; platform: string }>
      setNotificationCount: (count: number) => void
      authSession: { get: () => Promise<string | null>; set: (value: string | null) => Promise<boolean> }
      attachments: {
        list: () => Promise<import('./index').AttachmentInfo[]>
        add: () => Promise<{ added: import('./index').AttachmentInfo[]; rejected: string[] }>
        download: (id: string) => Promise<{ ok: true } | { ok: false; canceled: true } | { ok: false; error: string }>
        remove: (id: string) => Promise<boolean>
      }
      cloud: {
        status: () => Promise<{ configured: boolean }>
        upload: (bytes: Uint8Array, opts: { kind: 'clientes' | 'pessoas' | 'outros'; ownerId: string; accessToken: string }) => Promise<{ ok: true; image: import('./index').CloudImage } | { ok: false; error: string }>
        migrate: (legacyId: string, ownerId: string, accessToken: string) => Promise<{ ok: true; image: import('./index').CloudImage } | { ok: false; error: string }>
        onProgress: (cb: (pct: number) => void) => () => void
      }
      readClipboardImage: () => Promise<Uint8Array | null>
    }
  }
}
