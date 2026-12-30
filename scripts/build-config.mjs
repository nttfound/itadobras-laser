// Embute no build o endereço do projeto e a chave do aplicativo (lidos do .env da raiz ou do ambiente).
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
const token = get('VCM_APP_TOKEN')
const out = 'dist-electron/image-server.config.json'
// letras, números, "-" e "_": recusa por engano chaves do Supabase, URLs do Cloudinary e o texto de exemplo
const tokenOk = /^[A-Za-z0-9_-]{32,200}$/.test(token) && !/^(sb_|eyJ)/.test(token) && !/^x+$/i.test(token)

if (/^https:\/\/[A-Za-z0-9.-]+$/.test(url) && !url.includes('SEU-PROJETO') && tokenOk) {
  fs.mkdirSync('dist-electron', { recursive: true })
  fs.writeFileSync(out, JSON.stringify({ url, token }))
  console.log('Servidor de imagens configurado no build.')
} else {
  fs.rmSync(out, { force: true })
  console.warn('AVISO: defina VITE_SUPABASE_URL e VCM_APP_TOKEN (32+ letras/números) no .env; sem eles o app não envia imagens.')
  if (process.argv.includes('--require')) process.exit(1)
}
