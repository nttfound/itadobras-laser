import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.mjs'

// .env simples (sem dependências). Variáveis já definidas no ambiente têm prioridade (ex.: painel do Render).
const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '.env')
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const port = Number(process.env.PORT ?? 8787)
try {
  createApp({ env: process.env, log: (...a) => console.log(new Date().toISOString(), ...a) }).listen(port, () => console.log(`Servidor de imagens ouvindo na porta ${port}`))
} catch (e) {
  console.error(`Não foi possível iniciar: ${e.message}`)
  process.exit(1)
}
