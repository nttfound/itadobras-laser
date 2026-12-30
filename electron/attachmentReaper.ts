/**
 * Executado em segundo plano (Electron em modo Node) quando o app fecha com anexos ainda no prazo.
 * Verifica periodicamente e apaga os vencidos; encerra sozinho quando não sobra nada
 * (ou, no máximo, pouco depois do prazo do último anexo). Se o app for reaberto, ele sai.
 * Só toca na pasta de anexos recebida por argumento, pelas mesmas regras do AttachmentStore.
 */
import fs from 'node:fs'
import path from 'node:path'
import { AttachmentStore, REAPER_MAX_LIFETIME_MS, REAPER_PID_FILE } from './attachmentStore'

const dir = process.argv[2]
if (!dir || path.basename(dir) !== 'attachments') process.exit(1)

const store = new AttachmentStore(dir)
const pidFile = path.join(dir, REAPER_PID_FILE)
const started = Date.now()
let busy = false

// "Dono" do arquivo de pid = reaper vigente. Um reaper mais novo (ou o app, ao abrir) assume apagando/sobrescrevendo.
try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(pidFile, String(process.pid)) } catch { process.exit(1) }
const owns = () => { try { return fs.readFileSync(pidFile, 'utf8').trim() === String(process.pid) } catch { return false } }
function quit(): never {
  try { if (owns()) fs.unlinkSync(pidFile) } catch { /* nada a fazer */ }
  process.exit(0)
}

async function tick(): Promise<void> {
  if (busy) return
  busy = true
  try {
    if (!owns() || Date.now() - started > REAPER_MAX_LIFETIME_MS) quit()
    await store.sweep()
    if ((await store.pending()) === 0) quit()
  } catch { /* tenta de novo no próximo ciclo */ } finally { busy = false }
}

setInterval(() => void tick(), 10_000)
void tick()
