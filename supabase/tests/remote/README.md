# Validação remota controlada da Migration 07

Estes arquivos **não foram executados** e não abrem conexão automaticamente. Eles não contêm URL, chave ou senha.

## 1. Auditoria somente de leitura

Depois que a Migration 07 existir no banco que será auditado, abra o SQL Editor do Supabase com uma conta administrativa e execute `notifications_readonly_audit.sql`. O arquivo consulta apenas histórico de migrations, catálogo, triggers, funções, RLS e publicação Realtime.

## 2. Verificações SQL transacionais

`notifications_transactional_test.sql` usa dois perfis ativos já existentes, cria IDs aleatórios, insere mensagens/anexos temporários e valida contagem, isolamento, autoria, RLS, autorização Storage e idempotência. Não cria contas.

O arquivo termina com `ROLLBACK`; os inserts e leituras temporários não são confirmados nem publicados no Realtime. Execute-o somente depois de revisar que o alvo é o banco pretendido e autorizar essa conexão. Se o SQL Editor parar após um erro, execute `ROLLBACK` na mesma sessão antes de sair.

O teste usa `session_replication_role = replica` temporariamente para montar duas linhas históricas anteriores ao marco. Esse trecho requer uma sessão administrativa PostgreSQL que possa alterar essa configuração. A configuração é restaurada para `origin` antes dos demais casos e toda a transação é revertida no final.

## 3. Realtime e download real

O teste transacional não valida entrega de eventos: uma transação revertida não gera eventos confirmados para os clientes. Também cria somente a linha temporária em `storage.objects`; não envia bytes ao Storage.

Valide entrega Realtime e download real em um **Supabase Branch/projeto de teste isolado**, nunca na produção com os quatro usuários. São necessários dois perfis de teste já disponíveis nesse ambiente e sessões autenticadas de A e B; este procedimento não cria contas. Com A aberto em dois clientes e B em outro:

1. B envia uma mensagem e envia um PDF temporário.
2. Confirme que A vê ambas as notificações, inclusive no segundo cliente de A.
3. Abra o chat de A e inicie o download do anexo em A.
4. Confirme que os dois clientes de A limpam os indicadores e B continua com as notificações.
5. Remova o anexo temporário e descarte/reinicialize o Branch para remover a mensagem temporária.

Esses passos exigem commits para emitir eventos Realtime; por isso não devem ser executados em produção. Não execute `db push` para preparar o Branch sem autorização separada.

## 4. Separação de autorização

- **Somente leitura:** `notifications_readonly_audit.sql`.
- **Escritas temporárias revertidas:** `notifications_transactional_test.sql`; requer autorização explícita para conectar ao banco escolhido.
- **Escritas confirmadas e eventos Realtime:** somente Branch/projeto isolado, com autorização explícita e limpeza/reset ao final.
- **Aplicar Migration 07:** operação separada. Nenhum arquivo deste diretório a aplica.
