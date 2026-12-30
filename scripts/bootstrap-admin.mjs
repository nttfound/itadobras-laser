#!/usr/bin/env node
/**
 * Cria o administrador principal no Supabase (uma única vez). Rode no SEU computador, com as variáveis só no terminal:
 *   SUPABASE_URL=https://xxxx.supabase.co VCM_SECRET_KEY=sb_secret_... ADMIN_PASSWORD='senha-forte' node scripts/bootstrap-admin.mjs
 * A chave secreta nunca é gravada em arquivo nem enviada ao app. Idempotente: se o admin já existe, não faz nada.
 */
const url = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const key = process.env.VCM_SECRET_KEY ?? ''
const password = process.env.ADMIN_PASSWORD ?? ''
const username = (process.env.ADMIN_USERNAME ?? 'admin').toLowerCase()
if (!url.startsWith('https://') || !key || password.length < 8) {
  console.error('Defina SUPABASE_URL (https), VCM_SECRET_KEY e ADMIN_PASSWORD (mínimo 8 caracteres).'); process.exit(1)
}
// A chave no formato sb_secret_ NÃO é um JWT: vai somente em "apikey" (sem Authorization: Bearer).
const headers = { apikey: key, 'Content-Type': 'application/json' }
const email = `${username}@vcm.internal`

const exists = await fetch(`${url}/rest/v1/profiles?is_primary=eq.true&select=id,username`, { headers })
if (!exists.ok) { console.error('Não foi possível consultar o banco (as migrations já foram aplicadas?):', exists.status); process.exit(1) }
const found = await exists.json()
if (found.length) { console.log(`O administrador principal já existe (${found[0].username}). Nada a fazer.`); process.exit(0) }

const created = await fetch(`${url}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { username, name: 'Administrador' } }) })
const user = await created.json()
if (!created.ok || !user.id) { console.error('Falha ao criar o login:', user.msg ?? user.message ?? created.status); process.exit(1) }
const profile = await fetch(`${url}/rest/v1/profiles`, { method: 'POST', headers, body: JSON.stringify({ id: user.id, legacy_id: 'user-admin', username, name: 'Administrador', email, role: 'admin', is_primary: true, status: 'active' }) })
if (!profile.ok) {
  await fetch(`${url}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers }) // não deixa login sem perfil
  console.error('Falha ao criar o perfil:', profile.status); process.exit(1)
}
console.log(`Administrador principal criado. Entre com o usuário "${username}" e a senha que você definiu.`)
