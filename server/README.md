# Servidor de imagens (Cloudinary)

Único componente que conhece a **API Secret** do Cloudinary. O aplicativo (Electron) envia as imagens para cá com um token;
o servidor valida (tipo real pelo conteúdo e tamanho ≤ 5 MB), envia ao Cloudinary com assinatura e devolve só `publicId` e `secure_url`.
Também apaga imagens (somente as da pasta `visual-connection-manager/`). Sem dependências (Node 20+).

## 1. Configurar
```bash
cd server
cp .env.example .env        # o .env NUNCA vai ao GitHub (já está no .gitignore)
```
Edite `.env`:
```env
CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@dhinax1hg
APP_TOKENS=<token longo e aleatório>
PORT=8787
```
Gerar token: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## 2. Rodar / publicar
`npm start` (local) ou publique a pasta `server/` em Render, Railway, Fly.io ou uma VPS **atrás de HTTPS**
(nesses serviços, defina `CLOUDINARY_URL` e `APP_TOKENS` no painel de variáveis em vez de usar o arquivo `.env`).
Verifique: `GET https://SEU-SERVIDOR/health` → `{"ok":true}`.

## 3. Configurar cada computador com o app
O app aceita **somente HTTPS** (http apenas em localhost). Em cada PC, crie `%APPDATA%\Visual Connection Manager\cloud.json`:
```json
{ "url": "https://SEU-SERVIDOR", "token": "o mesmo valor de APP_TOKENS" }
```
(ou defina as variáveis de ambiente `VCM_IMAGE_API_URL` e `VCM_IMAGE_API_TOKEN`).
Sem essa configuração o app funciona normalmente, mas não envia imagens novas.

## Pastas no Cloudinary
`visual-connection-manager/clientes`, `/pessoas`, `/outros`. O `public_id` é `<dono>_<hash do conteúdo>`: reenviar a mesma imagem do mesmo dono não duplica.

## Rotas (todas, exceto /health, exigem `Authorization: Bearer <token>`)
- `POST /v1/images?folder=pessoas&owner=<id>` corpo = bytes da imagem → `201 { publicId, url, format, bytes, width, height }`
- `POST /v1/images/delete` `{ "publicId": "..." }` → `{ "result": "ok" | "not found" }`

Trocar o token: edite `APP_TOKENS` (aceita vários, separados por vírgula, para troca sem parada) e atualize o `cloud.json` dos PCs.
