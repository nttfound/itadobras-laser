# Visual Connection Manager

Electron + React + TypeScript + Vite + Tailwind + @xyflow/react. Dados 100% locais (localStorage).

## Comandos (Windows, Node 20+)
- `npm install`
- `npm run dev`   — desenvolvimento (Vite + Electron)
- `npm run start` — build de produção e abre o app
- `npm run dist`  — gera o instalador em `release/` (NSIS .exe). Execute no Windows.
- `npm test`      — testes das regras de relacionamento/layout

Ícone: coloque `build/icon.ico` (256x256) antes do `npm run dist`; o electron-builder o usa automaticamente.

## Estrutura
- `electron/` main + preload (contextIsolation, sem nodeIntegration, IPC mínimo)
- `src/services/relationshipService.ts` regras de agrupamento (hoje: cidade; pronto para regra por tags)
- `src/services/storageService.ts` camada de persistência substituível por banco
- `src/hooks/useWorkflow.ts` estado, CRUD, desfazer/refazer
- `src/components/` canvas, toolbar, sidebar, modais, menu de contexto

## Atalhos
Arrastar área vazia = mover · roda = zoom · Shift+arrastar = caixa de seleção · Ctrl+clique = multisseleção · Delete = excluir · Ctrl+Z / Ctrl+Y = desfazer/refazer · botão direito no nó = menu
