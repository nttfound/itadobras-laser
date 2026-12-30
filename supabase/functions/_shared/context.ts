
// Cola Deno <-> Supabase (não é testada em Node; a lógica de negócio está nos módulos puros ao lado)
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { bearer, reply, toResponse } from './http.ts'

export const env = (k: string): string | undefined => Deno.env.get(k)
const url = () => env('SUPABASE_URL')!
// A chave secreta fica SOMENTE aqui (variável de ambiente da função). Nunca vai para o app.
const secretKey = () => env('VCM_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY')!
const publicKey = () => env('VCM_PUBLISHABLE_KEY') ?? env('SUPABASE_ANON_KEY')!

export const serviceClient = (): SupabaseClient =>
  createClient(url(), secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false }
  })

export interface Authed {
  userId: string
  name: string
  role: 'admin' | 'user'
  status: 'active' | 'blocked'
  userClient: SupabaseClient
  service: SupabaseClient
}

/** Valida o token do usuário (Auth), carrega o perfil e exige conta ativa. */
export async function authenticate(req: Request): Promise<Authed | Response> {
  const token = bearer(req)

  if (!token) {
    return toResponse(reply(401, { error: 'Não autenticado.' }))
  }

  const userClient = createClient(url(), publicKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  })

  const { data, error } = await userClient.auth.getUser(token)

  if (error || !data.user) {
    console.error('[AUTH] Falha ao validar sessão:', {
      code: error?.code,
      status: error?.status,
      name: error?.name,
      message: error?.message
    })

    return toResponse(reply(401, { error: 'Sessão inválida.' }))
  }

  const service = serviceClient()

  const { data: p } = await service
    .from('profiles')
    .select('id,name,role,status')
    .eq('id', data.user.id)
    .maybeSingle()

  if (!p || p.status !== 'active') {
    return toResponse(reply(403, { error: 'Conta bloqueada ou inexistente.' }))
  }

  return {
    userId: p.id,
    name: p.name,
    role: p.role,
    status: p.status,
    userClient,
    service
  }
}