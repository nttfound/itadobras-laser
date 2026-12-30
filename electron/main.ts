import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, protocol, safeStorage, shell } from 'electron'
import { CLOUD_KINDS, CloudError, CloudImageClient, CloudRegistry, MAX_UPLOAD_BYTES, OWNER_RE, isPublicId, loadCloudConfig, type CloudKind } from './cloudImages'
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { ALLOWED_EXTENSIONS, AttachmentStore, ensureExtension } from './attachmentStore'
import { autoUpdater } from 'electron-updater'
import { configureAutoUpdates, configureWindowsLogin } from './startup'
import { setTaskbarNotificationOverlay } from './notifications'

const devUrl = process.env.VITE_DEV_SERVER_URL
const APP_USER_MODEL_ID = 'com.vcm.visualconnectionmanager'

// Mesmo AUMID do appId do electron-builder: mantém o agrupamento existente na barra de tarefas.
app.setAppUserModelId(APP_USER_MODEL_ID)

// A pasta de dados mantém o nome antigo: trocá-la faria o app abrir sem os cadastros, imagens e anexos já salvos.
const userDataDir = path.join(app.getPath('appData'), 'Visual Connection Manager')
fs.mkdirSync(userDataDir, { recursive: true })
app.setPath('userData', userDataDir)

// Uma única instância: duas janelas gravando os mesmos dados sobrescreveriam as alterações uma da outra.
const isPrimaryInstance = app.requestSingleInstanceLock()
if (!isPrimaryInstance) app.quit()
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

// Protocolo local só-leitura para exibir as imagens salvas (sem expor o sistema de arquivos).
protocol.registerSchemesAsPrivileged([{ scheme: 'vcm-image', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const NAME_RE = /^[a-f0-9]{64}(\.thumb)?\.webp$/
const ID_RE = /^[a-f0-9]{64}$/
const MAX_CLIPBOARD_PNG = 20 * 1024 * 1024
const imagesDir = () => path.join(app.getPath('userData'), 'images')
const authSessionFile = () => path.join(app.getPath('userData'), 'supabase-session.bin')

ipcMain.handle('auth-session:get', () => {
  try { if (safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(fs.readFileSync(authSessionFile())) } catch { /* sessão ausente ou ilegível: login de novo */ }
  return null
})
ipcMain.handle('auth-session:set', (_e, raw: unknown) => {
  if (typeof raw !== 'string' || !raw) { try { fs.unlinkSync(authSessionFile()) } catch { /* ausente */ }; return true }
  if (!safeStorage.isEncryptionAvailable()) return false
  try { fs.writeFileSync(authSessionFile(), safeStorage.encryptString(raw)); return true } catch { return false }
})

const isWebp = (b: Buffer) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'
function toBuffer(v: unknown): Buffer | null {
  if (v instanceof Uint8Array) return Buffer.from(v.buffer, v.byteOffset, v.byteLength)
  if (v instanceof ArrayBuffer) return Buffer.from(v)
  return null
}
// Imagens antigas salvas neste computador: somente leitura. Nada é apagado automaticamente.

// Fallback para formatos que o evento "paste" do Chromium não entrega (ex.: bitmap do Windows).
ipcMain.handle('clipboard:readImage', async () => {
  try {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t === 'image/png') ?? item.types.find((t) => t.startsWith('image/'))
      if (!type) continue
      const blob = await item.getType(type as 'image/png')
      if (blob.size === 0 || blob.size > MAX_CLIPBOARD_PNG) continue
      return new Uint8Array(await blob.arrayBuffer())
    }
  } catch { /* área de transferência indisponível */ }
  return null
})


// ---------------------------------------------------------------------------------------------
// Anexos globais (DXF, DWG, PDF, ZIP): compartilhados por todos os usuários do app, válidos por 60 min.
// O renderer só conhece ids; caminhos, cópia, abertura e exclusão ficam aqui no Main Process.
// ---------------------------------------------------------------------------------------------
const attachments = new AttachmentStore(path.join(app.getPath('userData'), 'attachments'))

ipcMain.handle('attachments:list', () => attachments.list())

ipcMain.handle('attachments:add', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  const options: Electron.OpenDialogOptions = {
    title: 'Adicionar anexos',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Arquivos permitidos (DXF, DWG, PDF, ZIP)', extensions: ALLOWED_EXTENSIONS.map((x) => x.slice(1)) }]
  }
  const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (res.canceled || res.filePaths.length === 0) return { added: [], rejected: [] }
  return attachments.add(res.filePaths) // valida a extensão de novo: o filtro do seletor não basta (dá para digitar *.*)
})

ipcMain.handle('attachments:download', async (e, id: unknown) => {
  if (typeof id !== 'string') return { ok: false, error: 'Anexo inválido.' }
  const info = (await attachments.list()).find((a) => a.id === id)
  if (!info) return { ok: false, error: 'O anexo não está mais disponível.' }
  const win = BrowserWindow.fromWebContents(e.sender)
  const options: Electron.SaveDialogOptions = {
    title: 'Baixar arquivo',
    defaultPath: path.join(app.getPath('downloads'), path.basename(info.name)), // nome e extensão originais
    filters: [{ name: `Arquivo ${info.ext.slice(1).toUpperCase()}`, extensions: [info.ext.slice(1)] }]
  }
  const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (res.canceled || !res.filePath) return { ok: false, canceled: true }
  const r = await attachments.exportTo(id, ensureExtension(res.filePath, info.ext)) // copia; o original fica intacto
  if (r === 'ok') return { ok: true }
  return { ok: false, error: r === 'unavailable' ? 'O anexo não está mais disponível.' : 'Não foi possível salvar o arquivo nesse local.' }
})

ipcMain.handle('attachments:remove', (_e, id: unknown) => (typeof id === 'string' ? attachments.remove(id) : false))

/** Com o app fechado, um processo leve e separado continua apagando os anexos quando vencerem. */
// Imagens na nuvem (Cloudinary) pela Edge Function `images`. A API Secret fica só no servidor; o app encaminha
// o JWT da sessão autenticada. O arquivo fica no Cloudinary; o app nunca o apaga.
// ---------------------------------------------------------------------------------------------
const cloudRegistry = new CloudRegistry(path.join(app.getPath('userData'), 'cloud-registry.json'))
const cloudConfig = loadCloudConfig(path.join(__dirname, 'image-server.config.json'))
const cloudClient = (): CloudImageClient | null => (cloudConfig ? new CloudImageClient(cloudConfig) : null)
const NOT_CONFIGURED = 'Esta versão do aplicativo foi gerada sem o servidor de imagens. Procure o administrador.'

async function cloudUpload(e: Electron.IpcMainInvokeEvent, bytes: Buffer, kind: CloudKind, ownerId: string, accessToken?: string) {
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false as const, error: 'A imagem é grande demais.' }
  if (!isWebp(bytes)) return { ok: false as const, error: 'Formato de imagem não suportado.' }
  const client = cloudClient()
  if (!client) return { ok: false as const, error: NOT_CONFIGURED }
  try {
    const image = await client.upload(bytes, kind, ownerId, accessToken ?? '', (pct) => { if (!e.sender.isDestroyed()) e.sender.send('cloud:progress', pct) })
    cloudRegistry.add(image) // lembrar o que foi enviado, para poder limpar depois se ficar sem uso
    return { ok: true as const, image }
  } catch (err) {
    return { ok: false as const, error: err instanceof CloudError ? err.message : 'Não foi possível enviar a imagem.' }
  }
}
const parseOwner = (v: unknown) => (typeof v === 'string' && OWNER_RE.test(v) ? v : null)

ipcMain.handle('cloud:status', () => ({ configured: !!cloudConfig }))
ipcMain.handle('cloud:upload', (e, raw: unknown, opts: unknown) => {
  const bytes = toBuffer(raw); const o = (opts ?? {}) as { kind?: unknown; ownerId?: unknown; accessToken?: unknown }
  const owner = parseOwner(o.ownerId); const kind = CLOUD_KINDS.find((k) => k === o.kind)
  if (!bytes || !owner || !kind || typeof o.accessToken !== 'string' || o.accessToken.length < 20) return { ok: false, error: 'Dados de imagem inválidos ou sessão expirada.' }
  return cloudUpload(e, bytes, kind, owner, o.accessToken)
})
// Migração única: sobe para a nuvem uma imagem que estava salva só neste computador.
ipcMain.handle('cloud:migrate', async (e, legacyId: unknown, ownerRaw: unknown, accessToken: unknown) => {
  const owner = parseOwner(ownerRaw)
  if (typeof legacyId !== 'string' || !ID_RE.test(legacyId) || !owner || typeof accessToken !== 'string' || accessToken.length < 20) return { ok: false, error: 'Dados inválidos ou sessão expirada.' }
  try { return await cloudUpload(e, await fs.promises.readFile(path.join(imagesDir(), `${legacyId}.webp`)), 'pessoas', owner, accessToken) } catch { return { ok: false, error: 'Imagem local não encontrada.' } }
})
ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }))

ipcMain.on('notifications:set-count', (e, count: unknown) => {
  if (process.platform !== 'win32' || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return
  const win = BrowserWindow.fromWebContents(e.sender)
  if (win) setTaskbarNotificationOverlay(win, nativeImage, count)
})

function createWindow(): void {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(app.getAppPath(), 'build', 'icon.ico')
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#0c0e13',
    title: 'ITADOBRAS LASER',
    icon: process.platform === 'win32' ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => win.show())

  // O renderer só impede o fechamento quando há alterações que não puderam ser salvas.
  win.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Continuar no aplicativo', 'Fechar mesmo assim'], defaultId: 0, cancelId: 0,
      message: 'Há alterações que não foram salvas.', detail: 'Se fechar agora, elas serão perdidas.'
    })
    if (choice === 1) e.preventDefault() // preventDefault aqui = permitir o fechamento
  })

  // Report the actual startup failure instead of leaving a silent dark window in packaged builds.
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) console.error(`[renderer] ${message} (${sourceId}:${line})`)
  })
  win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame) console.error(`[renderer:load] ${code} ${description}: ${url}`)
  })
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error(`[renderer:preload] ${preloadPath}: ${error.stack ?? error.message}`)
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[renderer:gone] ${details.reason}: ${details.exitCode}`)
  })

  // Links externos abrem no navegador do sistema; a janela nunca navega para fora do app
  // (isso também impede que soltar um arquivo na janela a faça abrir o arquivo).
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!devUrl || !url.startsWith(devUrl)) e.preventDefault()
  })

  const load = devUrl ? win.loadURL(devUrl) : win.loadFile(path.join(__dirname, '../dist/index.html'))
  void load.catch((error: unknown) => console.error('[renderer:load]', error))
}

app.whenReady().then(() => {
  if (!isPrimaryInstance) return
  configureWindowsLogin(app, app.isPackaged, process.platform)
  nativeTheme.themeSource = 'light' // o app tem tema próprio; não seguir o claro/escuro do Windows
  protocol.handle('vcm-image', async (req) => {
    const name = decodeURIComponent(new URL(req.url).pathname.replace(/^\//, ''))
    if (!NAME_RE.test(name)) return new Response('Not found', { status: 404 })
    const file = path.join(imagesDir(), name)
    if (!fs.existsSync(file)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
  if (!devUrl) Menu.setApplicationMenu(null)
  // Anexos: ao abrir, apaga os vencidos; durante a execução, verifica periodicamente (não depende de setTimeout por arquivo).
  createWindow()
  configureAutoUpdates(autoUpdater, app.isPackaged, process.platform)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => {
  if (!isPrimaryInstance) return
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
