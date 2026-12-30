# Visual Connection Manager — contexto para continuar em outra sessão

Cole este arquivo no início da nova conversa (junto com o zip do projeto) para retomar de onde paramos.

## O que é
App desktop Windows (Electron + React + TypeScript + Vite + Tailwind 3 + @xyflow/react 13 + lucide-react + electron-builder).
Canvas infinito estilo n8n/Make que mostra clientes agrupados por cidade. 100% local (localStorage). SEM banco, Supabase, API ou backend nesta fase.

## Regras de hierarquia no canvas (já implementadas)
- Cidade no topo do agrupamento.
- Abaixo, um nó por NOME distinto, lado a lado.
- Nome repetido na mesma cidade fica ABAIXO do anterior (sequência vertical), ligado ao anterior por linha curva.
- Comparação de nomes ignora maiúsculas/minúsculas e espaços extras.
- Primeiro item de cada nome liga na cidade; cada repetido liga ao item anterior.
- "Organizar automaticamente" sempre respeita essa hierarquia; se uma sequência colidir com outro grupo, reorganiza tudo.
- Canvas livre: arrastar nós, mover tela, zoom, seleção múltipla.

## Distribuição simétrica (atual)
- Colunas (um nome distinto por coluna) ficam centradas sob a cidade: ímpar = uma no centro; par = metade de cada lado.
- Máx. 5 colunas por faixa; acima disso quebra em faixas equilibradas (6 = 3+3, 10 = 5+5). Faixas seguintes ligam ao item logo acima (sem linhas atravessando cards).
- Só o agrupamento afetado é recalculado: ao criar, excluir ou mudar nome/cidade de itens (positions invalidadas por cidade). Posições arrastadas à mão nunca são mexidas fora disso. Se o agrupamento recalculado colidir com outro, reorganiza tudo (autoLayout).
- Toolbar sem botões/percentual de zoom; zoom pela roda do mouse segue funcionando.

## Cidades fixas e imagens (atual)
- Nós de cidade NÃO são arrastáveis (draggable:false em canvasUtils); pessoas continuam livres; canvas navega/zoom normal.
- "Organizar" limpa só as posições das pessoas e redistribui ao redor das cidades (que não se movem). Única exceção: se um agrupamento crescer e invadir outro, o app reorganiza tudo para evitar sobreposição.
- Imagem por PESSOA (Person.imageId = hash SHA-256). Formulário: seletor de arquivo, arrastar/soltar, Ctrl+V, substituir, remover.
- Renderer reduz a imagem (WebP, máx. 1024px + miniatura 128px; aceita JPG/JPEG/PNG/WEBP até 15 MB) e só grava ao salvar o formulário.
- Main Process (electron/main.ts) grava em userData/images via IPC (`images:save` valida WebP e tamanho; a gravação e a limpeza local foram removidas; `clipboard:readImage` é fallback do Ctrl+V). Imagens exibidas pelo protocolo somente-leitura `vcm-image://img/<id>[.thumb].webp` (regex estrita, sem path traversal). Preload expõe só `window.vcm.images` e `readClipboardImage`.
- Ctrl+V (hooks/useImagePaste.ts): não intercepta texto; em campo de texto só cola imagem se não houver texto na área de transferência.
- Card: miniatura 32px no lugar do ícone (fallback se falhar). NÃO há ampliação por hover: só clique (sem arrasto, tolerância 5px) abre um lightbox (portal, fundo escuro, X / clique fora / ESC fecham, proporção original, Delete bloqueado enquanto aberto). Clique no nome/outras áreas do card não abre.
- Nenhuma imagem é apagada automaticamente (nem no disco, nem no Cloudinary). Arquivos sem uso se acumulam.
- Electron 45: clipboard do main é assíncrono (clipboard.read()).

## Cards: pontos, observações e data (atual)
- Pontos de conexão (t/r/b/l, source+target) continuam sempre no DOM (o sistema de arestas precisa deles), mas ficam invisíveis (opacity 0) exceto os usados por alguma aresta. Quem decide é `canvas/handleStore.ts` (useSyncExternalStore por nó, alimentado pelas arestas em WorkflowCanvas; acompanha o arraste sem re-renderizar tudo).
- Observação: `Person.notes` (já era salvo) agora aparece no card, abaixo das tags, em até 3 linhas (title mostra o texto completo); sem observação não ocupa espaço.
- Data: `Person.createdAt` (ms) gravada UMA vez em addPerson/duplicatePerson; edição preserva (spread). Rodapé: "Criado em: DD/MM/AAAA" (pt-BR). Itens antigos sem o campo recebem a data do primeiro carregamento após a atualização (registryService.withRegistry). Texto "Conectado a N pessoas" removido dos cards de pessoa (o nó da cidade mantém a contagem).
- ROW_H do layout subiu de 180 para 210 para caber cards com observação sem sobrepor.

## Produção, abas e carga (atual)
- `Person.status`: 'pendente' (padrão) | 'produzindo' | 'pronto'. Nada é apagado ao mudar; createdAt/imagem/notas/tags preservados.
- Menu de contexto do card de pessoa: Editar · (sep) · Produzindo · Pronto · (sep) · Excluir. (Duplicar e Centralizar foram removidos; o menu da cidade não mudou.)
- Produzindo: chip âmbar "PRODUZINDO" + borda/anel âmbar. Pronto: sai do canvas, aba Pronto; reabrir (Pendente/Produzindo) devolve ao canvas.
- Itens Pronto NÃO entram em buildGraph/ensurePositions (só `isOpen` em utils/status.ts); a posição da cidade é mantida enquanto houver qualquer item dela; ao ir para Pronto o agrupamento se reequilibra.
- Abas (components/tabs/TabBar): Principal (canvas, mantido montado e oculto nas outras abas; Delete só atua na Principal), Pronto (views/ReadyView: busca por nome/cidade/tag/obs, filtro por cidade, reabrir), Carga (views/CargoView: cidades do dia da carga, itens em aberto agrupados por cidade).
- REGRA ÚNICA DA CARGA: `utils/cargo.ts` → `cargoWeekday(date)` (fuso America/Sao_Paulo via Intl): troca às 11:00; efetivo = hora>=11 ? dia+1 : dia; sábado/domingo → segunda. Hook `useCargo` reavalia a cada 15 s (troca sozinha às 11:00). Cidades da carga = `cityRecords` com weekday igual (várias cidades no mesmo dia são todas destacadas).
- Destaque no canvas: nó da cidade ativa com brilho + selo "CARGA ATIVA"; demais cidades esmaecidas (opacity .62) enquanto houver carga ativa visível; cor da cidade nunca muda.
- Testes: src/utils/cargo.test.ts (29 casos) + status Pronto em relationshipService.test.ts. Total 45.

## Tema escuro, finalização e vários dias (atual)
- A grade de pontos das abas Pronto/Carga (components/GridBackground.tsx, SVG) replica a geometria exata do <Background> do React Flow (gap 22, ponto Ø1,5, centro 11,75 do bloco) — medido pixel a pixel igual à Principal em zoom 100%. Na Principal os pontos escalam com o zoom do canvas; nas outras abas a escala é fixa (zoom 100%). A janela do Electron nasce com backgroundColor escuro (#0c0e13) para não piscar branco.
- ATENÇÃO (React Flow v13): o CSS dele usa `--xy-background-color-default: light-dark(transparent, #141414)`, ou seja, com o Windows em tema escuro ele pintava #141414 por cima do nosso fundo. Correção: `.react-flow { color-scheme: light; --xy-background-color: var(--vcm-bg) }` + `html { color-scheme: light }` + `nativeTheme.themeSource = 'light'` no main. Testar sempre com prefers-color-scheme claro E escuro (CDP Emulation.setEmulatedMedia).
- Tema escuro único nas 3 abas: variáveis `--vcm-bg` / `--vcm-dot` em index.css (Principal/RF, e classe `.vcm-dark-grid` nas abas Pronto e Carga). Cards continuam brancos; barra de abas, toolbar e menu de usuário mantêm o visual. Para mudar o fundo de tudo, edite as duas variáveis (e a cor do <Background> em WorkflowCanvas).
- Pronto: `Person.finishedAt` (ms) é campo separado do createdAt; gravado em setStatus('pronto') (a cada finalização, o mais recente vale) e REMOVIDO ao reabrir. Exibido em America/Sao_Paulo ("Finalizado em: DD/MM/AAAA às HH:mm", utils/format.ts). O card Pronto mostra só o selo Pronto (sem Pendente/Produzindo); reabrir é pelo botão "…" do card ou botão direito → "Reabrir como Pendente/Produzindo". Itens que já estavam Pronto antes dessa versão não têm finishedAt (não exibem a linha).
- Cidades: `CityRecord.weekdays: Weekday[]` (1–5, ordenado, ao menos 1) substitui `weekday`; migração automática em registryService.withRegistry (idempotente, sem duplicar). Cadastro com botões de dia (seleção múltipla). Helpers em utils/cargo.ts: citiesOnCargo, isCityOnCargo, normalizeWeekdays. Uma cidade fica ativa em cada um dos seus dias; várias cidades podem estar ativas no mesmo dia (canvas e aba Carga usam a mesma função).
- Testes: 50 (cargo, multi-dias, migração, formatação SP, status).

## Permissões por usuário (atual)
- `AppUser.role` ('admin' | 'user') e `AppUser.permissions` ({addPerson, manageTags}). Lista e regra únicas em `utils/permissions.ts` (`PERMISSIONS`, `userCan`). Admin principal (id user-admin) sempre pode tudo, não é editável nem excluível.
- Aplicação em 3 camadas: (1) UI esconde botão/menu (toolbar: Adicionar pessoa / Gerenciar tags; campo "Nova tag" do formulário de pessoa conta como Gerenciar Tags); (2) App só abre os modais com permissão (`openAddPerson`, `openTags`, `openAdmin`); (3) `useWorkflow(can)` RECUSA executar addPerson/addTag/updateTag/deleteTag sem permissão (testado em useWorkflow.permissions.test.tsx). `useAuth.setPermission` só funciona para o admin e nunca altera outro admin.
- Menu do usuário: "Gerenciar Permissões" só aparece para admin → `components/modals/PermissionsModal.tsx` (lista com tipo + indicadores, tela de edição com switches; salva na hora em `vcm:users:v1`).
- Usuários novos começam SEM permissões; usuários antigos migrados (userService.normalizeUsers) mantêm tudo que já podiam (nada é retirado sem o admin decidir). Sempre existe ao menos um admin.
- Testes: 56 no total.

## Confirmação de exclusão e Número de Pedidos (atual)
- Excluir card de pessoa SEMPRE passa por `components/modals/ConfirmDialog.tsx` (modal próprio, botão vermelho; foco em Cancelar; ESC/X/fora cancelam). Caminhos: menu de contexto "Excluir" e tecla Delete. A tecla é interceptada com `onBeforeDelete` do React Flow (retorna false e abre o diálogo) — senão o RF removeria o nó do estado antes da confirmação. Vários cards selecionados: "Excluir N itens?". O canvas fica sem reagir ao teclado enquanto o diálogo está aberto. (Exclusões de cliente/usuário seguem com o confirm antigo, fora do escopo.)
- Nó da cidade mostra "Número de Pedidos: N" = itens em aberto (Pendente+Produzindo; status ausente = Pendente). Vem de `buildGraph(openPeople)`, então Pronto nunca entra; cidade sem pedidos em aberto some do canvas (comportamento anterior mantido), logo "0" não chega a ser exibido no canvas.
- Testes: 59.

## Confirmação central e permissão de status (atual)
- Confirmação de exclusão UNIFICADA: `components/modals/ConfirmDelete.tsx` (Provider em main.tsx + hook `useConfirmDelete()` → `await confirmDelete({detail?})`). Título "Confirmar exclusão?", mensagem padrão, botões Cancelar/Excluir (vermelho); `detail` opcional mostra aviso de cascata (cliente com itens, tag em uso, vários itens). Usada em: pessoa (menu e tecla Delete via onBeforeDelete), cliente, cidade, usuário, tag. Nenhum confirm/alert/prompt nativo no código (teste estático em src/confirmDelete.static.test.ts garante isso e que cada exclusão confirma antes). Novas exclusões DEVEM usar o hook e entrar na lista do teste.
- Modal.tsx tem pilha: ESC fecha só o modal do topo (a confirmação não fecha a tela por baixo).
- Remover a imagem do formulário de pessoa NÃO pede confirmação (é só desanexar antes de salvar).
- Terceira permissão `changeStatus` ("Alterar Status dos Pedidos"): sem ela somem Produzindo/Pronto do menu do card, o botão "…" e o menu da aba Pronto; `useWorkflow.setStatus` recusa executar. Migração: usuários antigos recebem `changeStatus: true` (mantêm o que já podiam); novos usuários começam sem nenhuma permissão.
- Testes: 66.

## Anexos globais e Itapira fora da Carga (atual)
- ANEXOS GLOBAIS (não pertencem a cliente/cidade/pedido; mesma lista para todos os usuários do app): botão de clipe fixo no topo ESQUERDO (components/attachments/AttachmentsMenu.tsx, montado em App.tsx ao lado de TabBar/UserMenu; abas continuam centralizadas, menu do usuário à direita). Painel com "Adicionar arquivos" (seletor nativo do Windows, múltipla seleção), lista (nome + extensão, tamanho, "expira em N min"), Baixar (seletor "Salvar como" nativo; COPIA o anexo, o original continua até vencer; extensão original garantida por `ensureExtension`; IPC `attachments:download`, o antigo `open` foi removido) e Remover (passa por `useConfirmDelete`; está na lista de `confirmDelete.static.test.ts`). Sem permissão nova: qualquer usuário logado usa.
- Formatos: somente .dxf .dwg .pdf .zip (qualquer caixa). Validação no filtro do seletor E de novo no Main (`AttachmentStore.add`).
- Main Process (electron/main.ts + `electron/attachmentStore.ts`, Node puro/testável): pasta `userData/attachments/` com `index.json` (id, name, ext, size, createdAt, storedName) + arquivos `<uuid>.<ext>`. O renderer só conhece ids (IPC `attachments:list|add|open|remove`; preload expõe apenas `window.vcm.attachments`). Caminhos são sempre derivados da pasta de anexos; ids inválidos/com caminho são recusados.
- Expiração: 60 min por arquivo, a partir de `createdAt` (TTL em `ATTACHMENT_TTL_MS`). SEM setTimeout por arquivo: (1) varredura na abertura do app; (2) varredura a cada 30 s no Main; (3) `list()` sempre varre antes de responder; (4) com o app FECHADO, `electron/attachmentReaper.js` (processo destacado, ELECTRON_RUN_AS_NODE, iniciado em `will-quit` se houver anexos) varre a cada 10 s e sai sozinho quando não sobra nada (ou ~65 min). O app, ao abrir, apaga `reaper.pid` e o reaper sai. Lock de arquivo (`index.lock`) evita corrida entre app e reaper. Arquivo vencido mas travado (aberto em outro programa) fica escondido e é apagado numa próxima varredura. Só são apagados arquivos desta pasta com nome `<uuid>.<ext>` (+ `.part`).
- Empacotamento: `asarUnpack` de `dist-electron/attachmentReaper.js` e `attachmentStore.js` (package.json) para o reaper rodar fora do .asar. NÃO testado no instalador do Windows (só em Electron/Linux).
- ITAPIRA NÃO PARTICIPA DA CARGA: regra única em `utils/cargo.ts` (`CARGO_EXCLUDED_CITIES`, `isCityExcludedFromCargo`; compara sem maiúsc./acentos/espaços extras). `isCityOnCargo`/`citiesOnCargo` nunca incluem cidade excluída, quaisquer que sejam seus dias; por isso some da aba Carga, do selo "CARGA ATIVA", do ponto da aba e dos cálculos. No canvas, a cidade excluída também NÃO fica esmaecida quando outra cidade está em carga (`canvasUtils`). Cadastro, Principal, Pronto, pedidos e dias salvos continuam normais. Para excluir outra cidade, acrescente o nome em `CARGO_EXCLUDED_CITIES`.
- Testes (nesta etapa): 87 (inclui electron/attachmentStore.test.ts e Itapira em cargo.test.ts).

## Chat local em rede (atual)
- Botão flutuante discreto no canto inferior direito (components/chat/ChatWidget.tsx, montado em App.tsx; visível em todas as abas; minimizar/reabrir; contador de não lidas). Janela 340×460 com cabeçalho (status Conectado/Conectando/Sem conexão, engrenagem só para admin, minimizar), lista cronológica (enviadas à direita em escuro, recebidas à esquerda em cinza; nome + horário local em todas), campo fixo embaixo, Enter ou botão enviam. Sem mensagens anônimas (userId, nome e deviceId obrigatórios).
- ARQUITETURA (importante): usuários, dados e anexos ficam no localStorage/userData de CADA computador, então nada era compartilhado em rede. O chat usa um serviço no Main Process (electron/chatService.ts): UM computador é o SERVIDOR (HTTP + SSE na porta 47821, `chatServer.ts`; histórico em `userData/chat/chat-today.json`) e os demais são CLIENTES (`chatClient.ts`, reconecta sozinho) informando o IP do servidor em Chat > engrenagem (admin). Padrão de cada PC: servidor local. O renderer nunca acessa a rede (IPC `chat:*`, push `chat:event`). Sem banco, sem dependência nova.
- "Minha mensagem" = mesmo userId E mesmo deviceId (o admin tem o mesmo id em todos os PCs); deviceId fica em userData/device-id.
- LIMPEZA DIÁRIA 00:00 (horário local do servidor), `chatStore.ts`: `rollover()` compara o dia (AAAA-MM-DD local) e apaga tudo; é chamado na abertura (`load()` também reescreve o arquivo), a cada operação, por timeout exato até a meia-noite e por verificação a cada 30 s (`MidnightWatcher`; cobre PC suspenso/relógio alterado). Nada é apagado durante o dia. O servidor manda snapshot vazio a todos os clientes; cliente offline na virada recebe o retrato novo ao reconectar.
- Limites/segurança: texto até 2000 caracteres, corpo até 8 KB, 30 msgs/min por IP, POST exige application/json (bloqueia páginas de navegador). SEM autenticação na rede: qualquer máquina que alcance a porta pode ler/enviar (aceitável numa LAN confiável; futuro: chave compartilhada). O nome/id do usuário é informado pelo cliente (confiado).
- LIMITE ATUAL: o cadastro de usuários e os ANEXOS GLOBAIS continuam POR COMPUTADOR (só o chat atravessa a rede). Compartilhar anexos/usuários entre PCs exigirá o mesmo tipo de serviço (ou banco) numa próxima etapa.
- Testes: 101 (electron/chat.test.ts: meia-noite, reabertura, validação, dois serviços por socket; src/utils/chat.test.ts).

## Imagens no Cloudinary (atual)
- Armazenamento centralizado: o ARQUIVO fica no Cloudinary (cloud `dhinax1hg`, pastas `visual-connection-manager/{clientes,pessoas,outros}`); os METADADOS ficam no cadastro da pessoa (`Person.image: CloudImage` = id, publicId, url/secure_url, format, bytes, width, height, uploadedAt, ownerId, ownerType). NÃO existe banco: o "banco atual" continua sendo o localStorage de cada PC. Sem Base64 no cadastro.
- API Secret NUNCA no app: pasta `server/` (Node 20, zero dependências; `app.mjs` testável, `index.mjs`, README). É o único que lê `CLOUDINARY_URL` (`server/.env`, ignorado pelo git; modelo em `.env.example`). Rotas com token do app (`APP_TOKENS`): `POST /v1/images?folder&owner` (valida formato real WEBP/JPG/PNG por bytes e ≤5 MB, assina e envia; public_id = `<dono>_<hash16>` => sem duplicata) e `POST /v1/images/delete` (só ids da pasta do sistema). Precisa ser publicado atrás de HTTPS.
- App (Main): `electron/cloudImages.ts` (`CloudImageClient` com progresso real, retentativas 2x em falha temporária, mensagens em português; `CloudRegistry` guarda o que ESTE PC enviou; `loadCloudConfig`: só HTTPS, exceto localhost). Config por PC: `userData/cloud.json` {url, token} ou env `VCM_IMAGE_API_URL`/`VCM_IMAGE_API_TOKEN`. IPC `cloud:status|upload|migrate|progress`. A gravação local (`images:save`) foi removida; fica só o protocolo `vcm-image` para o LEGADO.
- Fluxo: PersonModal reduz a imagem (WebP ≤1024px) e só ENVIA ao salvar (`uploadImage`), com barra de progresso no ImageField. Falhou = nada é salvo e o formulário segue aberto com a mensagem. Exibição: `imageSources(person)` + `cloudUrl()` inserem transformações (`c_fill,w_96,h_96,f_auto,q_auto` na miniatura; `c_limit,w_1600,f_auto,q_auto` na ampliada => WebP/AVIF automático), `loading="lazy"`; sem foto/erro = ícone padrão; clique abre o lightbox como antes.
- Migração automática (`hooks/useCloudImages.ts`, 1x ao abrir): imagens locais antigas (`Person.imageId`) sobem para a nuvem (`applyCloudImages`, fora do desfazer). Não há limpeza automática (`images:gc` e `cloud:gc` foram removidos): os arquivos locais antigos permanecem após a migração.
- Permissão: trocar/remover imagem exige `addPerson` (ImageField fica somente leitura; `updatePerson` ignora a imagem sem a permissão).
- LIMITES: sem banco compartilhado, o cadastro (e portanto a referência da imagem) continua por computador; as imagens ficam acessíveis a qualquer PC que tenha a URL. O token do app fica em cada PC (revogável trocando `APP_TOKENS`). Não testado contra o Cloudinary real (sem credenciais no ambiente): fluxo validado com servidor real + Cloudinary simulado.
- Testes: 132 (server/app.test.ts, electron/cloudImages.test.ts, imageService.test.ts, noSecrets.static.test.ts, permissões/migração em useWorkflow.permissions.test.tsx).

## Supabase — backend pronto, app AINDA local (atual)
- Decisões do dono: login por USUÁRIO + senha (e-mail interno `usuario@vcm.internal`); dados reais vêm de UM computador; posições do canvas COMPARTILHADAS. Projeto: bwwxvoxweuxzndevgwzw. A Secret Key colada em conversa foi exposta: deve ser revogada; nunca vai em código/app.
- Feito e testado: `supabase/migrations` (esquema relacional com ids `text` preservados, RLS em todas as tabelas, gatilhos de permissão/versão/auditoria, RPCs `save_item/save_city/save_client/set_positions`, `purge_chat`, `orphan_images`, bucket `attachments`), `supabase/functions` (`admin-users`, `images`, `maintenance`; lógica pura em `_shared/` testada), `schedule.sql` (pg_cron), `scripts/bootstrap-admin.mjs`, `docs/SUPABASE.md`.
- Testes do banco: `npm run test:db` (Postgres local + simulador de auth/storage; 26 testes) e `supabase/tests/functions.test.ts` (18). NÃO testado: Realtime, GoTrue, Edge Functions no Deno real, pg_cron/pg_net, Cloudinary real.
- Revisão para o Supabase real: corrigido erro de tipo (deno check das 3 funções OK), removido `schema_paths` do config.toml, `revoke execute ... from anon` ao fim da migration 3; novo `scripts/verify-backend.mjs` (+ `scripts/package.json`) para verificar o projeto real; `docs/SUPABASE.md` agora tem o guia Windows/PowerShell (CLI via `npx`). O dono NÃO quer pedido de revogação da Secret Key: não insistir.
- PENDENTE (etapas 3–7): cliente `supabase-js` no app (login/sessão), reescrever `useWorkflow` para espelhar o banco (carga agrupada + Realtime + conflitos por `version`, desfazer local por operações inversas), usuários/permissões via `admin-users`, anexos no Storage, imagens via função `images`, chat via tabela `messages` + Realtime, ferramenta de migração do localStorage (backup, idempotente, validação) e remoção do `server/` Node e do serviço de chat em LAN.

## Interface atual
- Sem painel lateral; canvas em tela cheia.
- Toolbar inferior: Adicionar pessoa, Tags, Mover/Selecionar, Ajustar, Centralizar, Organizar, Desfazer/Refazer.
- Botão de anexos globais no canto superior esquerdo; botão do chat no canto inferior direito. Menu de usuário no canto superior direito: Gerenciar Clientes / Cidades / Usuários / Sair.
- Login local simulado (usuário inicial: admin / admin). "Sair" volta ao login.
- Menu de contexto (botão direito) em nós: pessoa (Editar, Duplicar, Excluir, Centralizar) e cidade (Visualizar pessoas, Centralizar).

## Cadastros
- Cidade: nome + dia da semana (seg–sex). Excluir bloqueado se houver clientes.
- Cliente: nome + cidade (escolhida entre cidades cadastradas). Excluir remove os itens dele do canvas.
- Adicionar pessoa: seleciona um cliente; nome e cidade vêm travados (para mudar a cidade, edita-se o cliente). Depois só tags e observações.
- Usuário: nome, usuário, senha; gerar senha, copiar, redefinir. Não exclui o usuário logado nem o último.
- Renomear cidade/cliente propaga para os itens do canvas.
- Dados antigos são migrados automaticamente (registryService.withRegistry).

## Estrutura
- electron/main.ts, preload.ts (contextIsolation, sem nodeIntegration, IPC mínimo)
- src/services/relationshipService.ts — buildGraph: cidade -> colunas por nome -> repetidos; regras de grupo extensíveis (futuro: tags)
- src/services/storageService.ts, userService.ts, registryService.ts — persistência local atrás de interfaces (trocáveis por banco)
- src/hooks/useWorkflow.ts (estado, CRUD, undo/redo, cascata de cadastros), useAuth.ts
- src/utils/graphUtils.ts (autoLayout, ensurePositions), canvasUtils.ts (nós/arestas), seedData.ts, password.ts, constants.ts
- src/components/: canvas/, toolbar/, menus/ (ContextMenu, UserMenu), modals/ (Person, Tag, Clients, Cities, Users, Modal), LoginScreen
- Testes: src/services/relationshipService.test.ts (vitest)

## Comandos
npm install · npm run dev · npm run start · npm test · npm run dist (instalador NSIS em release/)

## Estado e pendências
- Typecheck, testes (132) e build ok; testado no Electron em tela virtual: login, cadastros, integração com pessoa, migração, persistência.
- O instalador .exe NÃO foi gerado no ambiente Linux (electron-builder exigiu Wine). Gerar com `npm run dist` no Windows.
- Ícone do app: colocar build/icon.ico antes do dist.
- Senhas em texto simples no localStorage (só aceitável nesta fase); no futuro usar hash no servidor.
- Dia da semana da cidade ainda não é usado em filtros (previsto).

## Cuidados técnicos aprendidos
- @xyflow/react v13: `padding` do fitView precisa ser string em % (ex.: '15%'); fitView inicial só depois de useNodesInitialized; não usar onlyRenderVisibleElements com fit inicial.
- Nome/cidade do item vêm do cliente; mudar nome/cidade apaga a posição do item para reposicioná-lo na hierarquia.
- Não alterar desnecessariamente o design dos nós, conexões, cores e canvas.

## Integridade (correções das etapas 1 e 2)
- Dados ou usuários locais ilegíveis: `components/system/DataGuard.tsx` não monta o app; nada é gravado nem substituído por exemplo (`services/safeStorage.ts`, `CorruptDataError`). Sem backups. Índice de anexos ilegível: anexar/listar falham e nenhum arquivo é apagado (precisa de reparo manual do `attachments/index.json`).
- Falha ao salvar: faixa de aviso com "Tentar novamente"; ao fechar, grava o pendente e pergunta se ainda houver falha. Uma única instância do app.
- Desfazer/refazer é esvaziado na troca de usuário; atalhos ignorados na tela de login.
- "Gerenciar Usuários" é só do administrador (menu, App e `useAuth`).
- Banco: migration `20261222000005_integridade.sql` (ainda NÃO aplicada). `save_item/save_city/save_client`: sem versão = somente criar (não é mais upsert; a migração de dados da etapa 6 deve considerar isso); com versão = somente editar.

## Imagens (substitui o que foi dito acima sobre `server/`, `cloud.json` e `VCM_IMAGE_API_*`)
App → Edge Function `images` (JWT da sessão Supabase) → Cloudinary. Metadados usam a tabela `item_images`; a manutenção remove órfãs.
Build: `scripts/build-config.mjs` lê somente `VITE_SUPABASE_URL` para o endpoint de imagens. A manutenção não apaga imagens.
