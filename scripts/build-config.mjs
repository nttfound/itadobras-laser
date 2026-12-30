// Embute somente o endereço público do projeto para a Edge Function de imagens.
// Uso: node scripts/build-config.mjs [--require]   (--require: falha se faltar; usado no instalador)
import fs from 'node:fs'

const env = {}
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*["']?(.*?)["']?\s*$/.exec(line.replace(/^\uFEFF/, ''))
    if (m) env[m[1]] = m[2]
  }
}
const get = (k) => (process.env[k] || env[k] || '').trim()
const url = get('VITE_SUPABASE_URL').replace(/\/$/, '')
const out = 'dist-electron/image-server.config.json'

if (/^https:\/\/[A-Za-z0-9.-]+$/.test(url) && !url.includes('SEU-PROJETO')) {
  fs.mkdirSync('dist-electron', { recursive: true })
  fs.writeFileSync(out, JSON.stringify({ url }))
  console.log('Servidor de imagens configurado no build.')
} else {
  fs.rmSync(out, { force: true })
  console.warn('AVISO: defina VITE_SUPABASE_URL no .env; sem ela o app não envia imagens.')
  if (process.argv.includes('--require')) process.exit(1)
}
