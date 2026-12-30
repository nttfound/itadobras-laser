// Utilitários comuns às Edge Functions (Deno e testes em Node: só Web APIs)
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-owner-id, x-folder, x-app-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}
export interface Reply { status: number; body: unknown }
export const reply = (status: number, body: unknown): Reply => ({ status, body })
export const toResponse = (r: Reply): Response =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

/** Comparação em tempo constante (tokens/segredos). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder()
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))])
  const xa = new Uint8Array(x), ya = new Uint8Array(y)
  let diff = 0
  for (let i = 0; i < xa.length; i++) diff |= xa[i] ^ ya[i]
  return diff === 0
}
export const bearer = (req: Request) => { const h = req.headers.get('Authorization') ?? ''; return h.startsWith('Bearer ') ? h.slice(7) : '' }
