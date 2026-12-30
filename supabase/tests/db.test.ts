// @vitest-environment node
/**
 * Testa as migrations de verdade num PostgreSQL (com um simulador mínimo de auth/storage).
 * Execução:  VCM_TEST_PG=postgres://vcm_test:vcm_test@127.0.0.1:5432/vcm_test npx vitest run supabase
 * Sem a variável, os testes são ignorados (não exigem Postgres para o restante da suíte).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Pool } from 'pg'

const URL = process.env.VCM_TEST_PG
const ADMIN = '00000000-0000-0000-0000-00000000000a'
const MARIA = '00000000-0000-0000-0000-00000000000b' // addPerson + changeStatus
const JOAO = '00000000-0000-0000-0000-00000000000c'  // sem permissões
const BLOQ = '00000000-0000-0000-0000-00000000000d'  // bloqueada (tinha permissões)
const TAGGER = '00000000-0000-0000-0000-00000000000e' // manageTags

let pool: Pool
const dir = path.join(__dirname, '..')
const run = (sql: string) => pool.query(sql)
type R = { rows: any[]; error?: { code: string; message: string } }

/** Executa como um usuário (null = anon; 'service' = service_role) numa transação própria. */
async function q(who: string | null, sql: string, params: unknown[] = []): Promise<R> {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${who === null ? 'anon' : who === 'service' ? 'service_role' : 'authenticated'}`)
    if (who && who !== 'service') await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })])
    const r = await c.query(sql, params)
    await c.query('commit')
    return { rows: r.rows }
  } catch (e) {
    await c.query('rollback').catch(() => undefined)
    const err = e as { code: string; message: string }
    return { rows: [], error: { code: err.code, message: err.message } }
  } finally { c.release() }
}
const ok = (r: R) => { expect(r.error, r.error?.message).toBeUndefined(); return r.rows }
const denied = (r: R) => { expect(r.error?.code, r.error?.message ?? 'esperava erro').toBe('42501') }
const priv = (sql: string, p: unknown[] = []) => pool.query(sql, p)

describe.skipIf(!URL)('banco de dados (migrations, RLS, gatilhos)', () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: URL })
    await run(fs.readFileSync(path.join(dir, 'tests/stubs.sql'), 'utf8'))
    for (const f of fs.readdirSync(path.join(dir, 'migrations')).sort()) await run(fs.readFileSync(path.join(dir, 'migrations', f), 'utf8'))
  })
  afterAll(async () => { await pool?.end() })

  beforeEach(async () => {
    await run(`set session_replication_role = replica;
      delete from audit_log; delete from message_reads; delete from attachment_reads; delete from messages; delete from attachments; delete from item_tags; delete from items; delete from item_images;
      delete from clients; delete from city_weekdays; delete from cities; delete from tags; delete from user_permissions; delete from profiles; delete from auth.users;
      delete from storage.objects; set session_replication_role = origin;`)
    for (const [id, user, name, role, status] of [[ADMIN, 'admin', 'Administrador', 'admin', 'active'], [MARIA, 'maria', 'Maria', 'user', 'active'], [JOAO, 'joao', 'João', 'user', 'active'],
      [BLOQ, 'bloq', 'Bloqueada', 'user', 'blocked'], [TAGGER, 'tagger', 'Tagger', 'user', 'active']]) {
      await priv(`insert into auth.users (id, email) values ($1, $2)`, [id, `${user}@vcm.internal`])
      await priv(`insert into profiles (id, username, name, email, role, status, is_primary) values ($1,$2,$3,$4,$5,$6,$7)`, [id, user, name, `${user}@vcm.internal`, role, status, user === 'admin'])
    }
    for (const [u, p] of [[MARIA, 'addPerson'], [MARIA, 'changeStatus'], [MARIA, 'manageClients'], [MARIA, 'manageCities'], [MARIA, 'editOrders'], [MARIA, 'deleteOrders'], [BLOQ, 'addPerson'], [BLOQ, 'changeStatus'], [TAGGER, 'manageTags']]) await priv(`insert into user_permissions (user_id, permission_id) values ($1,$2)`, [u, p])
    await priv(`insert into cities (id, name) values ('city-1','Itapira'), ('city-2','Morungaba')`)
    await priv(`insert into city_weekdays values ('city-1',1), ('city-2',2), ('city-2',4)`)
    await priv(`insert into clients (id, name, city_id) values ('client-1','Ricardo','city-1'), ('client-2','Pedro','city-2')`)
    await priv(`insert into tags (id, name, color) values ('tag-1','Dobra','#6366f1'), ('tag-2','Solda','#ef4444'), ('tag-3','Corte','#10b981')`)
  })

  const newItem = (who: string, id = 'person-1', tags: string[] = ['tag-2', 'tag-1'], client = 'client-1', image: string | null = null) =>
    q(who, `select * from save_item($1,$2,$3,$4::text[],$5::uuid)`, [id, client, 'obs', tags, image])

  describe('acesso e autenticação', () => {
    it('anônimo não lê nada; usuário bloqueado não vê nem altera dados', async () => {
      for (const t of ['items', 'clients', 'cities', 'tags', 'messages', 'attachments', 'profiles', 'audit_log']) denied(await q(null, `select * from ${t}`))
      expect(ok(await q(BLOQ, 'select * from clients'))).toEqual([])
      expect(ok(await q(BLOQ, 'select username from profiles')).map((p) => p.username)).toEqual(['bloq']) // só o próprio, para exibir "conta bloqueada"
      denied(await newItem(BLOQ))
      expect(ok(await q(BLOQ, `select public.has_permission('addPerson') as p`))[0].p).toBe(false)
    })
    it('e-mail dos perfis não é exposto; usuário não altera papel/status, só a própria presença', async () => {
      denied(await q(JOAO, 'select email from profiles'))
      expect(ok(await q(JOAO, 'select username, role from profiles')).length).toBe(5)
      denied(await q(JOAO, `update profiles set role = 'admin' where id = $1`, [JOAO]))
      denied(await q(ADMIN, `update profiles set status = 'blocked' where id = $1`, [JOAO])) // nem o admin direto: só pela função administrativa
      ok(await q(JOAO, `update profiles set last_seen_at = now() where id = $1`, [JOAO]))
      expect((await priv(`select last_seen_at from profiles where id=$1`, [JOAO])).rows[0].last_seen_at).not.toBeNull()
      expect((await q(JOAO, `update profiles set last_seen_at = now() where id = $1 returning id`, [MARIA])).rows).toEqual([]) // de outra pessoa: 0 linhas
      denied(await q(JOAO, `insert into profiles (id, username, name, email) values (gen_random_uuid(),'x','x','x@x')`))
    })
  })

  describe('permissões aplicadas no banco', () => {
    it('Adicionar Pessoa: sem a permissão não cria item (nem por chamada direta)', async () => {
      denied(await newItem(JOAO))
      denied(await q(JOAO, `insert into items (id, client_id) values ('person-x','client-1')`))
      const it = ok(await newItem(MARIA))[0]
      expect(it).toMatchObject({ id: 'person-1', status: 'pendente', version: 1, created_by: MARIA })
      expect(ok(await q(JOAO, `select tag_id from item_tags where item_id='person-1' order by position`)).map((r) => r.tag_id)).toEqual(['tag-2', 'tag-1']) // ordem preservada
    })
    it('Alterar Status: exige a permissão; pronto grava o horário do servidor; reabrir limpa', async () => {
      await newItem(MARIA)
      denied(await q(JOAO, `update items set status='produzindo' where id='person-1'`))
      ok(await q(MARIA, `update items set status='produzindo' where id='person-1'`))
      const done = ok(await q(MARIA, `update items set status='pronto' where id='person-1' returning finished_at, finished_by`))[0]
      expect(done.finished_by).toBe(MARIA); expect(Math.abs(Date.now() - new Date(done.finished_at).getTime())).toBeLessThan(15_000)
      const re = ok(await q(MARIA, `update items set status='pendente' where id='person-1' returning finished_at, finished_by`))[0]
      expect(re).toEqual({ finished_at: null, finished_by: null })
    })
    it('Editar e excluir pedidos são independentes e o banco bloqueia rotas diretas', async () => {
      await newItem(MARIA)
      denied(await q(JOAO, `select * from save_item('person-1','client-1','bloqueado','{}'::text[],null,1)`))
      denied(await q(JOAO, `delete from items where id='person-1'`))
      ok(await q(ADMIN, `insert into user_permissions (user_id, permission_id) values ($1,'editOrders')`, [JOAO]))
      ok(await q(JOAO, `select * from save_item('person-1','client-1','editado','{}'::text[],null,1)`))
      denied(await q(JOAO, `delete from items where id='person-1'`))
      expect((await priv(`select notes from items where id='person-1'`)).rows[0].notes).toBe('editado')
    })
    it('Gerenciar Clientes não concede Gerenciar Cidades nem autoriza excluir pedidos vinculados', async () => {
      await newItem(MARIA)
      ok(await q(ADMIN, `insert into user_permissions (user_id, permission_id) values ($1,'manageClients')`, [JOAO]))
      ok(await q(JOAO, `select * from save_client('client-3','Novo','city-1')`))
      denied(await q(JOAO, `select * from save_city('city-3','Nova','#112233','{1}')`))
      denied(await q(JOAO, `delete from clients where id='client-1'`))
      expect((await priv(`select count(*)::int c from items where id='person-1'`)).rows[0].c).toBe(1)
    })
    it('quem edita só observação não consegue forjar horário de finalização nem autoria', async () => {
      await newItem(MARIA)
      ok(await q(JOAO, `update items set notes='nova', finished_at = now(), created_by = $1 where id='person-1'`, [JOAO]))
      const row = (await priv(`select notes, finished_at, created_by from items where id='person-1'`)).rows[0]
      expect(row).toMatchObject({ notes: 'nova', finished_at: null, created_by: MARIA })
    })
    it('novo item só nasce Pendente para quem não tem "Alterar Status"', async () => {
      await priv(`insert into user_permissions values ($1,'addPerson')`, [JOAO])
      denied(await q(JOAO, `insert into items (id, client_id, status) values ('person-9','client-1','pronto')`))
      expect(ok(await q(JOAO, `insert into items (id, client_id) values ('person-9','client-1') returning status`))[0].status).toBe('pendente')
    })
    it('Gerenciar Tags: só quem tem a permissão cria, edita e exclui (e o admin)', async () => {
      denied(await q(MARIA, `insert into tags (id, name, color) values ('tag-9','Nova','#112233')`))
      ok(await q(TAGGER, `insert into tags (id, name, color) values ('tag-9','Nova','#112233')`))
      ok(await q(TAGGER, `update tags set name='Outra' where id='tag-9'`))
      expect(ok(await q(MARIA, `update tags set name='X' where id='tag-9' returning id`))).toEqual([]) // RLS: nenhuma linha é afetada
      expect(ok(await q(MARIA, `delete from tags where id='tag-9' returning id`))).toEqual([])
      expect((await priv(`select name from tags where id='tag-9'`)).rows[0].name).toBe('Outra')
      ok(await q(TAGGER, `delete from tags where id='tag-9'`))
      ok(await q(ADMIN, `insert into tags (id, name, color) values ('tag-8','Adm','#112233')`)) // administrador tem tudo
      expect(ok(await q(JOAO, 'select id from tags')).length).toBe(4) // todos leem
    })
    it('só o administrador atribui/remove permissões; cada um só lê as próprias', async () => {
      denied(await q(JOAO, `insert into user_permissions (user_id, permission_id) values ($1,'addPerson')`, [JOAO]))
      expect(ok(await q(MARIA, `delete from user_permissions where user_id=$1 returning user_id`, [MARIA]))).toEqual([]) // não remove a própria
      expect((await priv(`select count(*)::int c from user_permissions where user_id=$1`, [MARIA])).rows[0].c).toBe(6)
      ok(await q(ADMIN, `insert into user_permissions (user_id, permission_id) values ($1,'manageTags')`, [JOAO]))
      expect((await priv(`select granted_by from user_permissions where user_id=$1 and permission_id='manageTags'`, [JOAO])).rows[0].granted_by).toBe(ADMIN)
      ok(await q(JOAO, `insert into tags (id, name, color) values ('tag-7','Dele','#112233')`)) // efeito imediato
      ok(await q(ADMIN, `delete from user_permissions where user_id=$1 and permission_id='manageTags'`, [JOAO]))
      denied(await q(JOAO, `insert into tags (id, name, color) values ('tag-6','Dele','#112233')`))
      expect(ok(await q(MARIA, 'select user_id from user_permissions')).every((r) => r.user_id === MARIA)).toBe(true)
      expect(ok(await q(ADMIN, 'select user_id from user_permissions')).length).toBeGreaterThan(4)
      expect((await q(ADMIN, `insert into user_permissions (user_id, permission_id) values ($1,'inexistente')`, [JOAO])).error?.code).toBe('23503') // só permissões do catálogo
    })
  })

  describe('histórico (auditoria)', () => {
    it('registra quem fez o quê, com valor anterior e novo; só admin lê; ninguém altera', async () => {
      await newItem(MARIA)
      ok(await q(MARIA, `update items set status='produzindo' where id='person-1'`))
      ok(await q(MARIA, `delete from items where id='person-1'`))
      const rows = ok(await q(ADMIN, `select * from audit_log where table_name='items' order by id`))
      expect(rows.map((r) => [r.action, r.user_name, r.user_id])).toEqual([['create', 'Maria', MARIA], ['status_change', 'Maria', MARIA], ['delete', 'Maria', MARIA]])
      expect(rows[1].old_value.status).toBe('pendente'); expect(rows[1].new_value.status).toBe('produzindo'); expect(rows[2].old_value.id).toBe('person-1')
      expect(ok(await q(JOAO, 'select * from audit_log'))).toEqual([]) // RLS: usuário comum não vê
      denied(await q(ADMIN, `update audit_log set action='x'`)); denied(await q(ADMIN, `delete from audit_log`))
      await expect(priv(`delete from audit_log`)).rejects.toThrow(/não pode ser modificado/) // nem o dono do banco
      await expect(priv(`truncate audit_log`)).rejects.toThrow(/não pode ser modificado/)
    })
    it('registra permissões, cadastros e exclusões administrativas', async () => {
      ok(await q(ADMIN, `insert into user_permissions (user_id, permission_id) values ($1,'manageTags')`, [JOAO]))
      ok(await q(ADMIN, `delete from user_permissions where user_id=$1 and permission_id='manageTags'`, [JOAO]))
      ok(await q(MARIA, `select * from save_city('city-3','Jacutinga','#aabbcc','{3}')`))
      ok(await q(MARIA, `select * from save_client('client-3','Novo','city-3')`))
      const a = ok(await q(ADMIN, `select action, table_name, record_id, user_name from audit_log where user_id is not null order by id`))
      expect(a).toEqual(expect.arrayContaining([
        { action: 'create', table_name: 'user_permissions', record_id: `${JOAO}:manageTags`, user_name: 'Administrador' },
        { action: 'delete', table_name: 'user_permissions', record_id: `${JOAO}:manageTags`, user_name: 'Administrador' },
        { action: 'create', table_name: 'cities', record_id: 'city-3', user_name: 'Maria' },
        { action: 'create', table_name: 'city_weekdays', record_id: 'city-3:3', user_name: 'Maria' },
        { action: 'create', table_name: 'clients', record_id: 'client-3', user_name: 'Maria' }]))
    })
    it('arrastar card (posição) não vira alteração, não muda versão e não polui o histórico', async () => {
      await newItem(MARIA)
      const before = (await priv(`select count(*)::int c from audit_log`)).rows[0].c
      ok(await q(JOAO, `select set_positions('{"person-1": {"x": 10.5, "y": 20}}'::jsonb, '{"city-1": {"x": 1, "y": 2}}'::jsonb)`))
      const it = (await priv(`select pos_x, pos_y, version from items where id='person-1'`)).rows[0]
      expect(it).toEqual({ pos_x: 10.5, pos_y: 20, version: 1 })
      expect((await priv(`select pos_x from cities where id='city-1'`)).rows[0].pos_x).toBe(1)
      expect((await priv(`select count(*)::int c from audit_log`)).rows[0].c).toBe(before)
    })
  })

  describe('conflitos de edição simultânea', () => {
    it('edição com versão antiga é recusada (40001); com a versão atual, passa e incrementa', async () => {
      await newItem(MARIA)
      const edit = (v: number, notes: string, who = MARIA) => q(who, `select * from save_item('person-1','client-1',$1,'{tag-3}'::text[],null,$2)`, [notes, v])
      expect(ok(await edit(1, 'A'))[0]).toMatchObject({ version: 2, notes: 'A' })
      const stale = await edit(1, 'B')
      expect(stale.error?.code).toBe('40001'); expect((await priv(`select notes from items where id='person-1'`)).rows[0].notes).toBe('A')
      expect(ok(await edit(2, 'C'))[0].version).toBe(3)
      expect((await q(MARIA, `select * from save_item('nao-existe','client-1','x','{}'::text[],null,1)`)).error?.code).toBe('P0002')
      expect((await priv(`select tag_id from item_tags where item_id='person-1'`)).rows.map((r) => r.tag_id)).toEqual(['tag-3'])
    })
    it('arrastar enquanto alguém edita não gera conflito', async () => {
      await newItem(MARIA)
      ok(await q(JOAO, `select set_positions('{"person-1": {"x": 1, "y": 1}}'::jsonb)`))
      expect(ok(await q(MARIA, `select * from save_item('person-1','client-1','ok','{}'::text[],null,1)`))[0].version).toBe(2)
    })
    it('cidade: versão antiga é recusada', async () => {
      ok(await q(MARIA, `select * from save_city('city-2','Morungaba','#112233','{2,4}',1)`))
      expect((await q(MARIA, `select * from save_city('city-2','Morungaba 2','#112233','{2,4}',1)`)).error?.code).toBe('40001')
    })
  })

  describe('cidades, clientes e integridade', () => {
    it('uma cidade pode ter vários dias de carga; ao menos um é obrigatório', async () => {
      ok(await q(MARIA, `select * from save_city('city-2','Morungaba','#112233','{2,4}',1)`))
      expect(ok(await q(JOAO, `select weekday from city_weekdays where city_id='city-2' order by 1`)).map((r) => r.weekday)).toEqual([2, 4])
      expect((await q(MARIA, `select * from save_city('city-2','Morungaba','#112233','{}')`)).error?.code).toBe('22023')
      ok(await q(MARIA, `select * from save_city('city-2','Morungaba','#112233','{4}',2)`))
      expect(ok(await q(JOAO, `select weekday from city_weekdays where city_id='city-2'`)).map((r) => r.weekday)).toEqual([4])
      expect((await q(MARIA, `select * from save_city('city-2','Itapira','#112233','{1}',3)`)).error?.code).toBe('23505') // nome repetido (sem diferenciar caixa)
      expect((await q(MARIA, `select * from save_city('city-9','  ITAPIRA ','#112233','{1}')`)).error?.code).toBe('23505')
      expect((await q(MARIA, `select * from save_city('city-9','Nova','vermelho','{1}')`)).error?.code).toBe('23514')
      expect((await q(MARIA, `select * from save_city('city-9','Nova','#112233','{6}')`)).error?.code).toBe('23514') // só seg–sex
    })
    it('cidade com clientes não é excluída; excluir cliente remove seus itens e tags', async () => {
      expect((await q(MARIA, `delete from cities where id='city-1'`)).error?.code).toBe('23503')
      await newItem(MARIA, 'person-1', ['tag-1'], 'client-1'); await newItem(MARIA, 'person-2', ['tag-1'], 'client-2')
      ok(await q(MARIA, `delete from clients where id='client-1'`))
      expect((await priv(`select id from items`)).rows.map((r) => r.id)).toEqual(['person-2'])
      expect((await priv(`select count(*)::int c from item_tags`)).rows[0].c).toBe(1)
    })
    it('tag em uso pode ser excluída (remove a associação, mantém o item)', async () => {
      await newItem(MARIA, 'person-1', ['tag-1', 'tag-2'])
      ok(await q(TAGGER, `delete from tags where id='tag-1'`))
      expect((await priv(`select tag_id from item_tags`)).rows.map((r) => r.tag_id)).toEqual(['tag-2'])
      expect((await priv(`select count(*)::int c from items`)).rows[0].c).toBe(1)
    })
  })

  describe('imagens (referências do Cloudinary)', () => {
    const asset = async (by: string, hash = 'a'.repeat(16)) => (await priv(
      `insert into item_images (public_id, secure_url, format, bytes, owner_id, uploaded_by) values ($1,'https://res.cloudinary.com/x/image/upload/v1/a.webp','webp',100,'person-1',$2) returning id`,
      [`visual-connection-manager/pessoas/person-1_${hash}`, by])).rows[0].id as string
    it('editOrders sem addPerson pode editar os demais campos, mas não alterar image_id', async () => {
      await newItem(MARIA)
      const img = await asset(MARIA, 'c'.repeat(16))
      const other = await asset(MARIA, 'f'.repeat(16))
      ok(await q(MARIA, `update items set image_id=$1 where id='person-1'`, [img]))
      ok(await q(ADMIN, `insert into user_permissions (user_id, permission_id) values ($1,'editOrders')`, [JOAO]))
      denied(await q(JOAO, `update items set image_id=$1 where id='person-1'`, [other]))
      denied(await q(JOAO, `update items set image_id=null where id='person-1'`))
      ok(await q(JOAO, `update items set notes='editado' where id='person-1'`))
      const row = (await priv(`select image_id, notes from items where id='person-1'`)).rows[0]
      expect(row).toEqual({ image_id: img, notes: 'editado' })
    })
    it('addPerson mantém a autorização para adicionar e remover imagem em pedido existente', async () => {
      await newItem(MARIA)
      const img = await asset(MARIA, 'd'.repeat(16))
      expect(ok(await q(MARIA, `update items set image_id=$1 where id='person-1' returning image_id`, [img]))[0].image_id).toBe(img)
      expect(ok(await q(MARIA, `update items set image_id=null where id='person-1' returning image_id`))[0].image_id).toBeNull()
    })
    it('administrador mantém todas as permissões novas e antigas, incluindo imagens', async () => {
      const permissions = ok(await q(ADMIN, `select
        public.has_permission('addPerson') as add_person,
        public.has_permission('manageTags') as manage_tags,
        public.has_permission('changeStatus') as change_status,
        public.has_permission('manageClients') as manage_clients,
        public.has_permission('manageCities') as manage_cities,
        public.has_permission('editOrders') as edit_orders,
        public.has_permission('deleteOrders') as delete_orders`))[0]
      expect(Object.values(permissions).every(Boolean)).toBe(true)
      await newItem(ADMIN)
      const img = await asset(ADMIN, 'e'.repeat(16))
      expect(ok(await q(ADMIN, `update items set image_id=$1 where id='person-1' returning image_id`, [img]))[0].image_id).toBe(img)
    })
    it('só quem tem "Adicionar Pessoa" usa imagens (inclusive as enviadas por outra pessoa); valida o formato do public_id e HTTPS', async () => {
      const mine = await asset(MARIA), others = await asset(JOAO, 'b'.repeat(16))
      ok(await newItem(MARIA, 'person-3', [], 'client-1', others))          // reutiliza imagem enviada por outra pessoa
      expect(ok(await newItem(MARIA, 'person-1', [], 'client-1', mine))[0].image_id).toBe(mine)
      denied(await q(JOAO, `update items set image_id = $1 where id='person-1'`, [others]))   // sem permissão não troca imagem
      denied(await q(JOAO, `update items set image_id = null where id='person-1'`))           // nem remove
      await expect(priv(`insert into item_images (public_id, secure_url, format, owner_id) values ('qualquer/coisa','https://x','webp','a')`)).rejects.toThrow(/check/)
      await expect(priv(`insert into item_images (public_id, secure_url, format, owner_id) values ('visual-connection-manager/pessoas/a_0123456789abcdef','http://x','webp','a')`)).rejects.toThrow(/check/)
      denied(await q(MARIA, `insert into item_images (public_id, secure_url, format, owner_id) values ('visual-connection-manager/pessoas/a_0123456789abcdef','https://x','webp','a')`)) // só a função de serviço registra
    })
    it('órfã = nenhum item usa; compartilhada só é órfã quando o último item a perde; reuso desmarca', async () => {
      const img = await asset(MARIA)
      await newItem(MARIA, 'person-1', [], 'client-1', img); await newItem(MARIA, 'person-2', [], 'client-1', img)
      const orphaned = async () => (await priv(`select orphaned_at from item_images where id=$1`, [img])).rows[0].orphaned_at
      ok(await q(MARIA, `delete from items where id='person-1'`)); expect(await orphaned()).toBeNull()
      ok(await q(MARIA, `update items set image_id = null where id='person-2'`)); expect(await orphaned()).not.toBeNull()
      expect((await priv(`select id from orphan_images('0 seconds')`)).rows.map((r) => r.id)).toEqual([img])
      expect((await priv(`select id from orphan_images('1 hour')`)).rows).toEqual([]) // carência (desfazer seguro)
      ok(await q(MARIA, `update items set image_id = $1 where id='person-2'`, [img])); expect(await orphaned()).toBeNull()
      expect((await priv(`select id from orphan_images('0 seconds')`)).rows).toEqual([])
    })
    it('enviada e nunca usada também é limpa após a carência; funções de manutenção são só do serviço', async () => {
      const img = await asset(MARIA)
      expect((await priv(`select id from orphan_images('0 seconds')`)).rows.map((r) => r.id)).toEqual([img])
      denied(await q(MARIA, `select * from orphan_images('0 seconds')`))
      expect(ok(await q('service', `select count(*)::int c from orphan_images('0 seconds')`))[0].c).toBe(1)
    })
  })

  describe('integridade (migration 000005)', () => {
    it('excluir usuário que criou, editou e finalizou um item esvazia a autoria sem falhar nem mudar a versão', async () => {
      ok(await newItem(MARIA))
      ok(await q(MARIA, `update items set status = 'pronto' where id = 'person-1'`))
      const before = (await priv(`select version from items where id = 'person-1'`)).rows[0]
      await priv(`delete from auth.users where id = $1`, [MARIA])
      expect((await priv(`select created_by, updated_by, finished_by, version from items where id = 'person-1'`)).rows[0])
        .toEqual({ created_by: null, updated_by: null, finished_by: null, version: before.version })
    })
    it('nomes repetidos (ignorando maiúsculas e espaços) são recusados', async () => {
      expect((await q(MARIA, `select * from save_client('c-x', '  ricardo ', 'city-1')`)).error?.code).toBe('23505')
      expect((await q(TAGGER, `insert into tags (id, name, color) values ('t-x', 'DOBRA', '#000000')`)).error?.code).toBe('23505')
    })
    it('mudar só as tags ou só os dias gera nova versão e a edição antiga é recusada', async () => {
      ok(await newItem(MARIA))
      const tags = (list: string[]) => q(MARIA, `select * from save_item('person-1','client-1','obs',$1::text[],null,1)`, [list])
      expect(ok(await tags(['tag-3']))[0].version).toBe(2)
      expect((await tags(['tag-1'])).error?.code).toBe('40001')
      expect(ok(await q(MARIA, `select * from save_city('city-1','Itapira',null,array[1,3]::smallint[],1)`))[0].version).toBe(2)
    })
    it('criar não sobrescreve e editar um excluído não o recria', async () => {
      expect((await q(MARIA, `select * from save_client('client-1', 'Outro', 'city-1')`)).error?.code).toBe('23505')
      expect((await q(MARIA, `select * from save_client('sumiu', 'Outro', 'city-1', 1)`)).error?.code).toBe('P0002')
    })
    it('imagem reservada para remoção não pode ser ligada a um item', async () => {
      const img = (await priv(`insert into item_images (public_id, secure_url, format, owner_id, uploaded_at)
        values ('visual-connection-manager/pessoas/p_0123456789abcdef', 'https://x/a.webp', 'webp', 'p', now() - interval '1 hour') returning id`)).rows[0].id
      expect(ok(await q('service', `select * from claim_orphan_images()`))).toHaveLength(1)
      expect((await newItem(MARIA, 'person-2', [], 'client-1', img)).error?.code).toBe('55006')
      denied(await q(MARIA, `select * from claim_orphan_images()`))
    })
  })

  describe('anexos globais', () => {
    it('prazo de 1 hora definido pelo servidor; formatos; expirados somem para todos', async () => {
      const r = ok(await q(MARIA, `insert into attachments (name, ext, size, storage_path, uploaded_by, uploaded_at, expires_at)
        values ('planta.dwg','.dwg',10,$1, $2, now() - interval '5 hours', now() + interval '99 hours') returning id, uploaded_at, expires_at, uploaded_by, storage_path`, [`${MARIA}/a.dwg`, MARIA]))[0]
      expect(new Date(r.expires_at).getTime() - new Date(r.uploaded_at).getTime()).toBe(3_600_000) // não dá para escolher outro prazo nem datas passadas
      expect(Math.abs(Date.now() - new Date(r.uploaded_at).getTime())).toBeLessThan(15_000)
      expect(r.uploaded_by).toBe(MARIA)
      denied(await q(MARIA, `update attachments set name='alterado.pdf' where id=$1`, [r.id]))
      await priv(`update attachments set name='administrativo.pdf', uploaded_by=$2, uploaded_at='2000-01-01', expires_at='2000-01-02', storage_path='outra/pasta.pdf' where id=$1`, [r.id, JOAO])
      const unchanged = (await priv(`select name, uploaded_by, uploaded_at, expires_at, storage_path from attachments where id=$1`, [r.id])).rows[0]
      expect(unchanged).toMatchObject({ name: 'administrativo.pdf', uploaded_by: MARIA, storage_path: r.storage_path })
      expect(new Date(unchanged.uploaded_at).getTime()).toBe(new Date(r.uploaded_at).getTime())
      expect(new Date(unchanged.expires_at).getTime()).toBe(new Date(r.expires_at).getTime())
      const serviceInserted = ok(await q('service', `insert into attachments (name, ext, size, storage_path, uploaded_by, uploaded_at)
        values ('servico.pdf','.pdf',10,'servico/servico.pdf',$1,'2000-01-01') returning uploaded_at, expires_at, uploaded_by`, [MARIA]))[0]
      expect(Math.abs(Date.now() - new Date(serviceInserted.uploaded_at).getTime())).toBeLessThan(15_000)
      expect(new Date(serviceInserted.expires_at).getTime() - new Date(serviceInserted.uploaded_at).getTime()).toBe(3_600_000)
      expect(serviceInserted.uploaded_by).toBe(MARIA)
      await priv(`delete from attachments where name in ('administrativo.pdf','servico.pdf')`)
      expect((await q(MARIA, `insert into attachments (name, ext, size, storage_path, uploaded_by) values ('v.exe','.exe',1,$1,$2)`, [`${MARIA}/v.exe`, MARIA])).error?.code).toBe('23514')
      const forged = ok(await q(MARIA, `insert into attachments (name, ext, size, storage_path, uploaded_by) values ('x.pdf','.pdf',1,$1,$2) returning uploaded_by`, [`${MARIA}/x.pdf`, JOAO]))[0]
      expect(forged.uploaded_by).toBe(MARIA) // não dá para enviar "como" outra pessoa: o servidor define
      ok(await q(MARIA, `delete from attachments where name='x.pdf'`))
      await priv(`set session_replication_role = replica;
        insert into attachments (name, ext, size, storage_path, uploaded_at, uploaded_by) values ('velho.zip','.zip',5,'u/velho.zip', now() - interval '2 hours', '${MARIA}');
        set session_replication_role = origin;`)
      expect(ok(await q(JOAO, `select name from attachments order by name`)).map((x) => x.name)).toEqual(['planta.dwg']) // todos veem o mesmo; vencido não aparece
      ok(await q(JOAO, `delete from attachments where name='planta.dwg'`)) // remoção manual
      expect((await priv(`select count(*)::int c from attachments`)).rows[0].c).toBe(1) // só o vencido restou (será limpo pela manutenção)
    })
    it('Storage: envio só na própria pasta e com extensão permitida; download só enquanto o anexo vale', async () => {
      ok(await q(JOAO, `insert into storage.objects (bucket_id, name, owner) values ('attachments', $1, $2)`, [`${JOAO}/a.pdf`, JOAO]))
      denied(await q(JOAO, `insert into storage.objects (bucket_id, name, owner) values ('attachments', $1, $2)`, [`${MARIA}/a.pdf`, JOAO]))
      denied(await q(JOAO, `insert into storage.objects (bucket_id, name, owner) values ('attachments', $1, $2)`, [`${JOAO}/a.exe`, JOAO]))
      denied(await q(null, `select * from storage.objects`))
      expect(ok(await q(MARIA, `select name from storage.objects`))).toEqual([]) // sem registro de anexo, não há download
      await priv(`insert into attachments (name, ext, size, storage_path, uploaded_by) values ('a.pdf','.pdf',1,$1,$2)`, [`${JOAO}/a.pdf`, JOAO])
      expect(ok(await q(MARIA, `select name from storage.objects`)).length).toBe(1)
      await priv(`set session_replication_role = replica; update attachments set uploaded_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'; set session_replication_role = origin`)
      expect(ok(await q(MARIA, `select name from storage.objects`))).toEqual([]) // vencido: indisponível mesmo antes da faxina
    })
  })

  describe('chat', () => {
    it('remetente e horário vêm do servidor (não dá para forjar); anônimas e vazias são recusadas', async () => {
      const m = ok(await q(MARIA, `insert into messages (user_id, user_name, content, created_at) values ($1,'Falso','oi','2020-01-01') returning *`, [JOAO]))[0]
      expect(m).toMatchObject({ user_id: MARIA, user_name: 'Maria' }); expect(Math.abs(Date.now() - new Date(m.created_at).getTime())).toBeLessThan(15_000)
      expect((await q(MARIA, `insert into messages (user_id, user_name, content) values ($1,'x','   ')`, [MARIA])).error?.code).toBe('23514')
      denied(await q(null, `insert into messages (user_id, user_name, content) values ($1,'x','oi')`, [MARIA]))
      expect(ok(await q(JOAO, 'select user_name, content from messages'))).toEqual([{ user_name: 'Maria', content: 'oi' }]) // todos veem
      denied(await q(MARIA, `update messages set content='alterada'`)); denied(await q(MARIA, `delete from messages`))
    })
    it('limpeza às 00:00 de São Paulo: 23:59:59 fica; 00:00:00 do dia seguinte apaga o dia anterior', async () => {
      await priv(`insert into messages (user_id, user_name, content, created_at) values
        ($1,'Maria','dia 19 manhã','2026-12-19 09:00:00-03'), ($1,'Maria','dia 19 23:59:59','2026-12-19 23:59:59-03'), ($1,'Maria','dia 20 00:00:00','2026-12-20 00:00:00-03')`, [MARIA])
      expect((await priv(`select public.purge_chat('2026-12-19 23:59:59-03')`)).rows[0].purge_chat).toBe(0)   // ainda é dia 19: nada é apagado
      expect((await priv(`select public.purge_chat('2026-12-20 00:00:00-03')`)).rows[0].purge_chat).toBe(2)   // virou o dia: apaga tudo do dia 19
      expect((await priv(`select content from messages`)).rows.map((r) => r.content)).toEqual(['dia 20 00:00:00'])
      expect((await priv(`select public.purge_chat('2026-12-20 23:59:59-03')`)).rows[0].purge_chat).toBe(0)
      expect((await priv(`select public.purge_chat('2026-12-21 00:00:00-03')`)).rows[0].purge_chat).toBe(1)
      expect((await priv(`select public.sp_day_start('2026-12-20 02:59:59+00')`)).rows[0].sp_day_start.toISOString()).toBe('2026-12-19T03:00:00.000Z') // 23:59:59 de SP ainda é dia 19
      expect((await priv(`select public.sp_day_start('2026-12-20 03:00:00+00')`)).rows[0].sp_day_start.toISOString()).toBe('2026-12-20T03:00:00.000Z')
    })
    it('mensagens de dias anteriores já ficam invisíveis (RLS) mesmo antes de o job apagar; só o serviço executa a limpeza', async () => {
      await priv(`set session_replication_role = replica;
        insert into messages (user_id, user_name, content, created_at) values ('${MARIA}','Maria','ontem', now() - interval '1 day 1 hour');
        set session_replication_role = origin;`)
      await q(MARIA, `insert into messages (user_id, user_name, content) values ($1,'x','hoje')`, [MARIA])
      expect(ok(await q(JOAO, 'select content from messages')).map((r) => r.content)).toEqual(['hoje'])
      denied(await q(MARIA, `select public.purge_chat()`))
      expect(ok(await q('service', `select public.purge_chat() as n`))[0].n).toBe(1)
    })
    it('created_at não muda em UPDATE e INSERT privilegiado recebe horário do banco', async () => {
      const message = ok(await q(MARIA, `insert into messages (user_id,user_name,content) values ($1,'x','timestamp protegido') returning id,created_at`, [MARIA]))[0]
      await priv(`update messages set content='editada pelo serviço' where id=$1`, [message.id])
      const after = (await priv(`select created_at from messages where id=$1`, [message.id])).rows[0].created_at
      expect(new Date(after).getTime()).toBe(new Date(message.created_at).getTime())

      const privilegedInsert = ok(await q('service', `insert into messages (user_id,user_name,content,created_at) values ($1,'serviço','nova via serviço','2000-01-01') returning created_at`, [MARIA]))[0]
      expect(Math.abs(Date.now() - new Date(privilegedInsert.created_at).getTime())).toBeLessThan(15_000)
    })
  })

  describe('notificações sincronizadas por usuário', () => {
    const counts = async (who: string) => ok(await q(who, 'select unread_notification_counts() as counts'))[0].counts as { messages: number; attachments: number }
    const cutoff = async () => (await priv('select notification_started_at from notification_config where singleton')).rows[0].notification_started_at as Date
    const sendMessage = async (sender: string, text: string) => ok(await q(sender,
      `insert into messages (user_id, user_name, content) values ($1, 'Nome ignorado', $2) returning id`, [ADMIN, text]))[0].id as string
    const addAttachment = async (sender: string, name: string) => {
      const path = `${sender}/${name}`
      ok(await q(sender, `insert into storage.objects (bucket_id,name,owner) values ('attachments',$1,$2)`, [path, sender]))
      return ok(await q(sender,
        `insert into attachments (name, ext, size, storage_path, uploaded_by) values ($1, '.pdf', 10, $2, $3) returning id`,
        [name, path, ADMIN]))[0].id as string
    }

    it('registra messages_meta somente em INSERT e attachments_meta em INSERT/UPDATE', async () => {
      const triggers = (await priv(`select c.relname as table_name, t.tgtype::int as trigger_type
        from pg_trigger t join pg_class c on c.oid=t.tgrelid
        where t.tgname='a_meta' and c.oid in ('public.messages'::regclass,'public.attachments'::regclass) and not t.tgisinternal`)).rows
      expect(triggers.find((row) => row.table_name === 'messages')?.trigger_type).toBe(7) // row + before + insert
      expect(triggers.find((row) => row.table_name === 'attachments')?.trigger_type).toBe(23) // row + before + insert + update
    })

    it('ignora o histórico anterior ao marco e conta somente mensagens/anexos posteriores', async () => {
      const beforeCutoff = new Date((await cutoff()).getTime() - 1000)
      await priv(`set session_replication_role = replica;
        insert into messages (user_id, user_name, content, created_at) values ('${TAGGER}','Tagger','Histórico anterior','${beforeCutoff.toISOString()}');
        insert into attachments (name, ext, size, storage_path, uploaded_by, uploaded_at) values ('antigo.pdf','.pdf',10,'${TAGGER}/antigo.pdf','${TAGGER}','${beforeCutoff.toISOString()}');
        set session_replication_role = origin;`)
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 0 })

      await sendMessage(TAGGER, 'Nova após o marco')
      await addAttachment(TAGGER, 'novo.pdf')
      expect(await counts(MARIA)).toEqual({ messages: 1, attachments: 1 })
      expect(await counts(JOAO)).toEqual({ messages: 1, attachments: 1 })

      // Chamadas independentes simulam reconexão/reinício: estado vem do banco e permanece lido.
      const currentMessage = ok(await q(TAGGER, `select id from messages where content='Nova após o marco' order by created_at desc limit 1`))[0].id as string
      const currentAttachment = ok(await q(TAGGER, `select id from attachments where name='novo.pdf' order by uploaded_at desc limit 1`))[0].id as string
      ok(await q(MARIA, 'select mark_messages_read(array[$1::uuid])', [currentMessage]))
      ok(await q(MARIA, 'select mark_attachment_viewed($1::uuid)', [currentAttachment]))
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 0 })
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 0 })
      expect(await counts(JOAO)).toEqual({ messages: 1, attachments: 1 })
    })

    it('marca mensagem e anexo só para o usuário que leu; o outro mantém ambos não lidos', async () => {
      const messageId = await sendMessage(TAGGER, 'Aviso')
      const attachmentId = await addAttachment(TAGGER, 'planta.pdf')
      expect(await counts(MARIA)).toEqual({ messages: 1, attachments: 1 })
      expect(await counts(JOAO)).toEqual({ messages: 1, attachments: 1 })

      ok(await q(MARIA, 'select mark_messages_read(array[$1::uuid]) as inserted', [messageId]))
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 1 })
      expect(await counts(JOAO)).toEqual({ messages: 1, attachments: 1 })

      expect(ok(await q(MARIA, 'select mark_attachment_viewed($1::uuid) as viewed', [attachmentId]))[0].viewed).toBe(true)
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 0 })
      expect(await counts(JOAO)).toEqual({ messages: 1, attachments: 1 })
    })

    it('receber não marca como lido; mensagens e anexos próprios não entram na contagem', async () => {
      await sendMessage(TAGGER, 'Chegou via realtime')
      await addAttachment(TAGGER, 'recebido.pdf')
      expect(await counts(MARIA)).toEqual({ messages: 1, attachments: 1 })

      await sendMessage(MARIA, 'Minha mensagem')
      await addAttachment(MARIA, 'meu.pdf')
      expect(await counts(MARIA)).toEqual({ messages: 1, attachments: 1 })
      expect(await counts(JOAO)).toEqual({ messages: 2, attachments: 2 })
    })

    it('persiste leituras em transações seguintes, sem expor ou aceitar gravação no estado de outra pessoa', async () => {
      const messageId = await sendMessage(TAGGER, 'Persistente')
      const attachmentId = await addAttachment(TAGGER, 'persistente.pdf')
      ok(await q(MARIA, 'select mark_messages_read(array[$1::uuid])', [messageId]))
      ok(await q(MARIA, 'select mark_attachment_viewed($1::uuid)', [attachmentId]))
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 0 })
      expect(ok(await q(JOAO, 'select message_id from message_reads where user_id=$1', [MARIA]))).toEqual([])
      expect(ok(await q(JOAO, 'select attachment_id from attachment_reads where user_id=$1', [MARIA]))).toEqual([])
      expect(ok(await q(MARIA, 'select message_id from message_reads where user_id=$1', [MARIA]))).toHaveLength(1)
      denied(await q(JOAO, 'insert into message_reads (user_id,message_id) values ($1,$2)', [MARIA, messageId]))
      denied(await q(JOAO, 'insert into attachment_reads (user_id,attachment_id) values ($1,$2)', [MARIA, attachmentId]))
      denied(await q(MARIA, 'update message_reads set read_at=now() where user_id=$1', [MARIA]))
      denied(await q(MARIA, 'delete from attachment_reads where user_id=$1', [MARIA]))
      expect(ok(await q(MARIA, 'select notification_started_at from notification_config where singleton')).length).toBe(1)
      denied(await q(MARIA, 'update notification_config set notification_started_at=now()'))
    })

    it('ignora mensagens próprias/inexistentes e anexos próprios/inacessíveis', async () => {
      const ownMessage = await sendMessage(MARIA, 'Própria')
      expect(ok(await q(MARIA, 'select mark_messages_read(array[$1::uuid]) as inserted', [ownMessage]))[0].inserted).toBe(0)
      expect(ok(await q(MARIA, "select mark_messages_read(array['ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid]) as inserted"))[0].inserted).toBe(0)
      const ownAttachment = await addAttachment(MARIA, 'proprio.pdf')
      expect(ok(await q(MARIA, 'select mark_attachment_viewed($1::uuid) as viewed', [ownAttachment]))[0].viewed).toBe(false)
      expect(ok(await q(MARIA, "select mark_attachment_viewed('ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid) as viewed"))[0].viewed).toBe(false)
      const missingObject = ok(await q(TAGGER, `insert into attachments (name,ext,size,storage_path,uploaded_by)
        values ('sem-arquivo.pdf','.pdf',10,'${TAGGER}/missing.pdf',$1) returning id`, [TAGGER]))[0].id as string
      expect(ok(await q(MARIA, 'select mark_attachment_viewed($1::uuid) as viewed', [missingObject]))[0].viewed).toBe(false)
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 0 })
      denied(await q(BLOQ, 'select mark_messages_read(array[$1::uuid])', [ownMessage]))
    })

    it('operações concorrentes não duplicam leituras nem afetam o estado de outro usuário', async () => {
      const messageId = await sendMessage(TAGGER, 'Concorrente')
      const attachmentId = await addAttachment(TAGGER, 'concorrente.pdf')
      const results = await Promise.all([
        q(MARIA, 'select mark_messages_read(array[$1::uuid]) as inserted', [messageId]),
        q(MARIA, 'select mark_messages_read(array[$1::uuid]) as inserted', [messageId])
      ])
      expect(results.every((result) => !result.error)).toBe(true)
      expect(results.reduce((sum, result) => sum + Number(result.rows[0].inserted), 0)).toBe(1)
      expect((await priv('select count(*)::int as n from message_reads where user_id=$1 and message_id=$2', [MARIA, messageId])).rows[0].n).toBe(1)

      const views = await Promise.all([
        q(MARIA, 'select mark_attachment_viewed($1::uuid) as viewed', [attachmentId]),
        q(JOAO, 'select mark_attachment_viewed($1::uuid) as viewed', [attachmentId])
      ])
      expect(views.every((result) => !result.error)).toBe(true)
      expect((await priv('select count(*)::int as n from attachment_reads where attachment_id=$1', [attachmentId])).rows[0].n).toBe(2)
      expect(await counts(MARIA)).toEqual({ messages: 0, attachments: 0 })
      expect(await counts(JOAO)).toEqual({ messages: 1, attachments: 0 })
    })

    it('publica as duas tabelas de leitura no Realtime', async () => {
      const result = await priv(`select tablename from pg_publication_tables where pubname='supabase_realtime'
        and schemaname='public' and tablename in ('message_reads','attachment_reads') order by tablename`)
      expect(result.rows.map((row) => row.tablename)).toEqual(['attachment_reads', 'message_reads'])
    })
  })

  describe('migração (contexto privilegiado)', () => {
    it('upsert idempotente preserva ids, datas e autoria originais; sem duplicar', async () => {
      const ins = () => priv(`insert into items (id, client_id, status, created_at, created_by, finished_at, notes)
        values ('person-legacy','client-1','pronto','2025-03-02 10:00:00-03',$1,'2025-03-03 15:30:00-03','antigo')
        on conflict (id) do update set client_id = excluded.client_id, status = excluded.status, notes = excluded.notes, finished_at = excluded.finished_at`, [MARIA])
      await ins(); await ins()
      const r = (await priv(`select (count(*) over ())::int c, created_at, finished_at, created_by, status from items where id='person-legacy'`)).rows[0]
      expect(r.c).toBe(1); expect(r.created_at.toISOString()).toBe('2025-03-02T13:00:00.000Z'); expect(r.finished_at.toISOString()).toBe('2025-03-03T18:30:00.000Z'); expect(r.created_by).toBe(MARIA)
      await expect(priv(`insert into items (id, client_id, status, finished_at) values ('p2','client-1','pendente', now())`)).rejects.toThrow(/items_finished_only_when_ready/)
    })
  })
})
