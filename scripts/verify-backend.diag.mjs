#!/usr/bin/env node
/**
 * Verifica o backend Supabase (somente leitura, exceto --realtime, que envia 1 mensagem de teste ao chat).
 *
 * PowerShell:
 *   $env:SUPABASE_URL = 'https://bwwxvoxweuxzndevgwzw.supabase.co'
 *   $env:VCM_PUBLISHABLE_KEY = 'sb_publishable_...'
 *   $env:ADMIN_PASSWORD = '...'            # opcional: habilita as verificações com login
 *   $env:CRON_SECRET = '...'               # opcional: testa a função maintenance
 *   node verify-backend.mjs [--realtime]
 * Nenhum valor é gravado em arquivo nem exibido.
 */
const url = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const pub = process.env.VCM_PUBLISHABLE_KEY ?? ''
const user = (process.env.ADMIN_USERNAME ?? 'admin').toLowerCase()
const pass = process.env.ADMIN_PASSWORD ?? ''
const cron = process.env.CRON_SECRET ?? ''
const wantRealtime = process.argv.includes('--realtime')
const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)
if (!(url.startsWith('https://') || local) || !pub) { console.error('Defina SUPABASE_URL (https) e VCM_PUBLISHABLE_KEY.'); process.exit(2) }

let failed = 0, passed = 0, skipped = 0
const ok = (m) => { passed++; console.log(`  ✔ ${m}`) }
// Diagnóstico: só status e campos de erro, com segredos mascarados. O corpo completo nunca é impresso.
let last = null, token = ''
const clean = (v) => {
  let t = String(v ?? '')
  for (const s of [pass, cron, pub, token]) if (s) t = t.split(s).join('***')
  return t.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '***').replace(/sb_(secret|publishable)_[\w-]+/g, '***').replace(/cloudinary:\/\/\S+/g, '***').slice(0, 300)
}
const diag = (r) => {
  const j = r.json && !Array.isArray(r.json) ? r.json : {}
  const info = ['code', 'statusCode', 'error_code', 'error', 'message', 'msg', 'error_description', 'details', 'hint']
    .filter((k) => ['string', 'number'].includes(typeof j[k])).map((k) => `${k}=${clean(j[k])}`)
  if (r.error) info.push(`rede=${clean(r.error)}`)
  return `${r.method} ${r.path} => HTTP ${r.status}${info.length ? ` | ${info.join(' | ')}` : ''}`
}
const bad = (m, hint) => { failed++; console.log(`  ✖ ${m}${hint ? `\n      → ${clean(hint)}` : ''}${last ? `\n      [diag] ${diag(last)}` : ''}`) }
const skip = (m) => { skipped++; console.log(`  – ${m} (ignorado)`) }
const check = (cond, m, hint) => (cond ? ok(m) : bad(m, hint))
const call = async (path, { method = 'GET', token, body, headers = {} } = {}) => {
  try {
    const r = await fetch(`${url}${path}`, { method, headers: { apikey: pub, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body })
    let json = null; try { json = await r.json() } catch { /* sem corpo */ }
    return (last = { method, path, status: r.status, json })
  } catch (e) { return (last = { method, path, status: 0, json: null, error: String(e.message ?? e) }) }
}
const section = (t) => console.log(`\n${t}`)

section('1. Conexão e segurança sem login')
const root = await call('/rest/v1/')
check(root.status === 200, 'API REST responde com a chave publishable', 'confira SUPABASE_URL e VCM_PUBLISHABLE_KEY')
if (root.status === 0) { console.log(`\nSem conexão: ${root.error}`); process.exit(1) }
const anon = await call('/rest/v1/items?select=id&limit=1')
check(anon.status === 401 || anon.status === 403 || (anon.status === 200 && Array.isArray(anon.json) && anon.json.length === 0), 'usuário anônimo NÃO lê itens', 'as migrations (RLS) não foram aplicadas? rode "supabase db push"')
const anonMsgs = await call('/rest/v1/messages?select=id&limit=1')
check(anonMsgs.status !== 200 || anonMsgs.json?.length === 0, 'usuário anônimo NÃO lê mensagens do chat')
for (const fn of ['images', 'admin-users']) {
  const r = await call(`/functions/v1/${fn}`, { method: 'POST', body: '{}' })
  check(r.status === 401, `função "${fn}" publicada e exige login`, r.status === 404 ? `não publicada: supabase functions deploy ${fn} --no-verify-jwt` : `status ${r.status}`)
}
const m0 = await call('/functions/v1/maintenance', { method: 'POST', body: '{}' })
check(m0.status === 401, 'função "maintenance" publicada e exige o CRON_SECRET', m0.status === 404 ? 'não publicada' : `status ${m0.status}`)

section('2. Administrador (login)')
if (!pass) skip('defina ADMIN_PASSWORD para testar login, tabelas, permissões e funções')
else {
  const login = await call('/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${user}@vcm.internal`, password: pass }) })
  token = login.json?.access_token ?? ''
  check(!!token, `login de "${user}" funciona`, 'o administrador foi criado? (scripts/bootstrap-admin.mjs) senha correta? "Confirm email" desativado?')
}
if (token) {
  const prof = await call(`/rest/v1/profiles?username=eq.${user}&select=id,role,status,is_primary`, { token })
  const p = prof.json?.[0]
  check(p?.role === 'admin' && p?.status === 'active', 'perfil existe como administrador ativo', 'rode o bootstrap-admin.mjs')
  check(p?.is_primary === true, 'é o administrador principal')
  const email = await call('/rest/v1/profiles?select=email&limit=1', { token })
  check(email.status >= 400, 'e-mail dos perfis não é exposto pela API')

  section('3. Tabelas, catálogo e bucket')
  for (const t of ['profiles', 'permissions', 'user_permissions', 'cities', 'city_weekdays', 'clients', 'tags', 'items', 'item_tags', 'item_images', 'attachments', 'messages', 'audit_log']) {
    const r = await call(`/rest/v1/${t}?select=*&limit=1`, { token })
    check(r.status === 200, `tabela ${t}`, `status ${r.status}: migrations aplicadas?`)
  }
  const perms = await call('/rest/v1/permissions?select=id&order=id', { token })
  check(JSON.stringify(perms.json?.map((x) => x.id)) === JSON.stringify(['addPerson', 'changeStatus', 'manageTags']), 'catálogo de permissões (addPerson, manageTags, changeStatus)')
  const b = await call('/storage/v1/bucket/attachments', { token })
  check(b.status === 200 && b.json?.public === false, 'bucket "attachments" existe e é privado', 'migration 4 aplicada?')

  section('4. Funções com login de administrador')
  const au = await call('/functions/v1/admin-users', { method: 'POST', token, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', username: '!', name: 'x', password: 'x' }) })
  check(au.status === 400, 'admin-users reconhece o administrador (chave secreta configurada)', au.status === 401 || au.status === 403 || au.status === 500 ? `status ${au.status}: confira o secret VCM_SECRET_KEY` : `status ${au.status}`)
  const im = await call('/functions/v1/images', { method: 'POST', token, headers: { 'x-folder': 'pessoas', 'x-owner-id': 'teste', 'Content-Type': 'application/octet-stream' }, body: '' })
  check(im.status === 400, 'images: Cloudinary configurado e permissão verificada no banco', im.status === 500 ? 'secret CLOUDINARY_URL ausente ou com o valor de exemplo' : `status ${im.status} ${im.json?.error ?? ''}`)
  if (cron) {
    const mt = await call('/functions/v1/maintenance', { method: 'POST', token: cron, body: '{}' })
    check(mt.status === 200 && Array.isArray(mt.json?.errors) && mt.json.errors.length === 0, 'maintenance executa sem erros', `status ${mt.status} ${JSON.stringify(mt.json)}`)
  } else skip('defina CRON_SECRET para testar a função maintenance')
}

section('5. Realtime')
last = null // o diagnóstico HTTP não se aplica aos eventos abaixo
if (!wantRealtime) skip('rode com --realtime (envia 1 mensagem de teste ao chat; ela some à meia-noite)')
else if (!token) skip('requer ADMIN_PASSWORD')
else {
  const { createClient } = await import('@supabase/supabase-js').catch(() => ({}))
  if (!createClient) bad('@supabase/supabase-js não instalado', 'rode "npm install" dentro da pasta scripts')
  else {
    const sb = createClient(url, pub, { auth: { persistSession: false } })
    const t0 = Date.now()
    const log = (m) => console.log(`      [diag +${Date.now() - t0}ms] ${clean(m)}`)
    const signIn = await sb.auth.signInWithPassword({ email: `${user}@vcm.internal`, password: pass })
    log(`login do cliente Realtime: ${signIn.error ? signIn.error.message : 'ok'}`)
    const got = new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 10000)
      sb.channel('verify').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => { log('evento INSERT recebido'); clearTimeout(t); resolve(true) })
        .on('system', {}, (p) => log(`system: extension=${p.extension} status=${p.status} message=${p.message}`))
        .subscribe(async (s, err) => {
          log(`canal: ${s}${err ? ` (${err.message})` : ''}`)
          if (s !== 'SUBSCRIBED') return
          const r = await sb.from('messages').insert({ user_id: (await sb.auth.getUser()).data.user.id, user_name: 'x', content: 'teste de verificação do Realtime' })
          log(`insert em messages: HTTP ${r.status}${r.error ? ` code=${r.error.code} message=${r.error.message}` : ' ok'}`)
        })
    })
    check(await got, 'evento Realtime recebido (INSERT em messages)', 'tabela fora da publicação supabase_realtime? Realtime desativado no projeto?')
    await sb.removeAllChannels()
  }
}
console.log(`\nResultado: ${passed} ok, ${failed} falha(s), ${skipped} ignorado(s)`)
process.exit(failed ? 1 : 0)
