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
const bad = (m, hint) => { failed++; console.log(`  ✖ ${m}${hint ? `\n      → ${hint}` : ''}`) }
const skip = (m) => { skipped++; console.log(`  – ${m} (ignorado)`) }
const check = (cond, m, hint) => (cond ? ok(m) : bad(m, hint))
const call = async (path, { method = 'GET', token, body, headers = {} } = {}) => {
  try {
    const r = await fetch(`${url}${path}`, { method, headers: { apikey: pub, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body })
    let json = null; try { json = await r.json() } catch { /* sem corpo */ }
    return { status: r.status, json }
  } catch (e) { return { status: 0, json: null, error: String(e.message ?? e) } }
}
const section = (t) => console.log(`\n${t}`)

section('1. Conexão e segurança sem login')
// A raiz /rest/v1/ só aceita Secret Key; a chave publishable é validada numa tabela real.
const anon = await call('/rest/v1/items?select=id&limit=1')
if (anon.status === 0) { console.log(`\nSem conexão: ${anon.error}`); process.exit(1) }
// 42501 = o Postgres recusou o anônimo (esperado): a chave foi aceita e a requisição chegou ao banco.
const denied = (anon.status === 401 || anon.status === 403) && anon.json?.code === '42501'
const rows = anon.status === 200 && Array.isArray(anon.json) ? anon.json.length : null
const why = `HTTP ${anon.status} ${anon.json?.code ?? ''} ${anon.json?.message ?? ''}`.replaceAll(pub, '***')
check(denied || rows !== null, 'API REST aceita a chave publishable',
  anon.status === 401 || anon.status === 403 ? `falha de autenticação (${why}): confira SUPABASE_URL e VCM_PUBLISHABLE_KEY` : `resposta inesperada (${why})`)
check(denied || rows === 0, 'usuário anônimo NÃO lê itens',
  rows > 0 ? 'o anônimo leu dados: revise as permissões e o RLS de items' : 'não verificado: a consulta não recebeu a resposta esperada')
const anonMsgs = await call('/rest/v1/messages?select=id&limit=1')
check(anonMsgs.status !== 200 || anonMsgs.json?.length === 0, 'usuário anônimo NÃO lê mensagens do chat')
for (const fn of ['images', 'admin-users']) {
  const r = await call(`/functions/v1/${fn}`, { method: 'POST', body: '{}' })
  check(r.status === 401, `função "${fn}" publicada e exige autorização`, r.status === 404 ? `não publicada: supabase functions deploy ${fn} --no-verify-jwt` : `status ${r.status}`)
}
const m0 = await call('/functions/v1/maintenance', { method: 'POST', body: '{}' })
check(m0.status === 401, 'função "maintenance" publicada e exige o CRON_SECRET', m0.status === 404 ? 'não publicada' : `status ${m0.status}`)

let token = ''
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

  section('3. Tabelas e catálogo')
  for (const t of ['profiles', 'permissions', 'user_permissions', 'cities', 'city_weekdays', 'clients', 'tags', 'items', 'item_tags', 'item_images', 'attachments', 'messages', 'audit_log']) {
    // profiles tem permissão por coluna (email é bloqueado), então select=* seria recusado.
    const cols = t === 'profiles' ? 'id,legacy_id,username,name,role,is_primary,status,created_at,last_seen_at' : '*'
    const r = await call(`/rest/v1/${t}?select=${cols}&limit=1`, { token })
    check(r.status === 200, `tabela ${t}`, `status ${r.status}: migrations aplicadas?`)
  }
  const perms = await call('/rest/v1/permissions?select=id&order=id', { token })
  check(JSON.stringify(perms.json?.map((x) => x.id)) === JSON.stringify(['addPerson', 'changeStatus', 'manageTags']), 'catálogo de permissões (addPerson, manageTags, changeStatus)')
  // O bucket "attachments" não é consultado aqui: usuário comum não lê metadados de bucket. Confira no SQL Editor.

  section('4. Funções com login de administrador')
  const au = await call('/functions/v1/admin-users', { method: 'POST', token, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', username: '!', name: 'x', password: 'x' }) })
  check(au.status === 400, 'admin-users reconhece o administrador (chave secreta configurada)', au.status === 401 || au.status === 403 || au.status === 500 ? `status ${au.status}: confira o secret VCM_SECRET_KEY` : `status ${au.status}`)
  const anonImage = await call('/functions/v1/images', { method: 'POST', headers: { 'x-folder': 'pessoas', 'x-owner-id': 'teste', 'Content-Type': 'application/octet-stream' }, body: '' })
  check(anonImage.status === 401, 'images: rejeita requisições sem sessão', `status ${anonImage.status}`)
  const im = await call('/functions/v1/images', { method: 'POST', token, headers: { 'x-folder': 'pessoas', 'x-owner-id': 'teste', 'Content-Type': 'application/octet-stream' }, body: '' })
  check(im.status === 400, 'images: aceita sessão válida e Cloudinary está configurado', `status ${im.status} ${im.json?.error ?? ''}`)
  if (cron) {
    const mt = await call('/functions/v1/maintenance', { method: 'POST', token: cron, body: '{}' })
    check(mt.status === 200 && Array.isArray(mt.json?.errors) && mt.json.errors.length === 0, 'maintenance executa sem erros', `status ${mt.status} ${JSON.stringify(mt.json)}`)
  } else skip('defina CRON_SECRET para testar a função maintenance')
}

section('5. Realtime')
if (!wantRealtime) skip('rode com --realtime (envia 1 mensagem de teste ao chat; ela some à meia-noite)')
else if (!token) skip('requer ADMIN_PASSWORD')
else {
  const { createClient } = await import('@supabase/supabase-js').catch(() => ({}))
  if (!createClient) bad('@supabase/supabase-js não instalado', 'rode "npm install" dentro da pasta scripts')
  else {
    const sb = createClient(url, pub, { auth: { persistSession: false } })
    const timers = []
    const within = (promise, ms, msg) => Promise.race([promise, new Promise((_, reject) => timers.push(setTimeout(() => reject(new Error(msg)), ms)))])
    try {
      const { data, error } = await within(sb.auth.signInWithPassword({ email: `${user}@vcm.internal`, password: pass }), 15000, 'tempo esgotado no login')
      if (error) throw new Error(`login: ${error.message}`)

      const content = `teste de verificação do Realtime ${Date.now()}`
      let ready, received, fail
      const subscribed = new Promise((resolve) => { ready = resolve })
      const event = new Promise((resolve) => { received = resolve })
      const failure = new Promise((_, reject) => { fail = (msg) => reject(new Error(msg)) })
      failure.catch(() => {}) // o CLOSED emitido na limpeza final não é um erro

      sb.channel(`verify-${Date.now()}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => { if (p.new?.content === content) received() })
        // SUBSCRIBED só confirma o canal; é esta mensagem que confirma a escuta do banco.
        .on('system', {}, (p) => {
          if (p.extension !== 'postgres_changes') return
          if (p.status === 'ok') ready()
          else fail(`inscrição em postgres_changes recusada: ${p.message}`)
        })
        .subscribe((status, err) => {
          if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) fail(`canal ${status}${err?.message ? `: ${err.message}` : ''}`)
        })

      await within(Promise.race([subscribed, failure]), 20000, 'tempo esgotado aguardando a confirmação de postgres_changes')
      const ins = await within(sb.from('messages').insert({ user_id: data.user.id, user_name: 'x', content }), 15000, 'tempo esgotado ao inserir a mensagem')
      if (ins.error) throw new Error(`insert em messages: HTTP ${ins.status} ${ins.error.code ?? ''} ${ins.error.message}`)
      await within(Promise.race([event, failure]), 15000, 'inscrição confirmada e mensagem inserida, mas o evento não chegou')
      ok('evento Realtime recebido (INSERT em messages)')
    } catch (e) {
      bad('evento Realtime recebido (INSERT em messages)', String(e.message ?? e).replaceAll(pub, '***'))
    } finally {
      timers.forEach(clearTimeout)
      await sb.removeAllChannels()
    }
  }
}
console.log(`\nResultado: ${passed} ok, ${failed} falha(s), ${skipped} ignorado(s)`)
process.exit(failed ? 1 : 0)
