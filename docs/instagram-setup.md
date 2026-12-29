# Instagram no WACRM — setup (Unified Login)

Integração para Instagram Directs e comentários na mesma caixa de entrada do
WhatsApp, usando a **Instagram API with Unified Login**: Facebook Login for
Business com `config_id`, token Business Integration System User e chamadas
em `graph.facebook.com`. Não exige Página do Facebook; exige portfólio
empresarial. Fluxo supervisionado: o GPT apenas sugere; um agente revisa e
clica em enviar. Webhook e rascunho nunca enviam mensagem.

> Apps novos não têm **API setup with Instagram login**
> (`graph.instagram.com`, permissões `instagram_business_*`). Esse caminho
> antigo foi removido do código.

Fontes oficiais Meta (consultadas em 2026-12-29):

- Get started: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started
- Authentication: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication
- Permissions: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/permissions
- Webhooks: https://developers.facebook.com/documentation/instagram-platform/webhooks/setup
- Migration: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/migration

## O que já está no código

- Migration `supabase/migrations/076_instagram_channel.sql` (sem mudança de
  schema para Unified Login):
  - `channel` em contatos, conversas e mensagens, default `whatsapp`;
  - IDs externos do Instagram e contexto de comentário/mídia;
  - `instagram_config` por conta, token criptografado, sem leitura pela
    role `authenticated`; `token_expires_at NULL` = token sem expiração.
- Login: diálogo `https://www.facebook.com/dialog/oauth` com `client_id`
  (ID do app Meta), `config_id`, `redirect_uri`, `response_type=code`,
  `prompt=login` e `state` assinado + cookie HttpOnly. **Sem parâmetro
  `scope`** — as permissões vêm da configuração.
- Callback:
  1. troca o código em `GET graph.facebook.com/v27.0/oauth/access_token`
     com ID/segredo do app Meta;
  2. valida o token em `/debug_token` (válido, mesmo app, tipo
     `SYSTEM_USER`, permissões concedidas de fato);
  3. descobre a conta em `GET /me/assigned_instagram_accounts`
     (`fields=id,username,name,profile_picture_url`), com
     `client_business_id` de `GET /me`;
  4. se a lista vier vazia (gap conhecido quando a conta está no mesmo
     portfólio que é dono do app), usa os IDs de `granular_scopes` do
     `debug_token` e testa cada um como conta do Instagram;
  5. assina webhooks em `POST /{ig-id}/subscribed_apps`.
  - Se mais de uma conta for compartilhada, a conexão é recusada pedindo
    compartilhar somente a conta deste CRM.
- Envio supervisionado em `graph.facebook.com/v27.0`:
  - direct: `POST /{ig-id}/messages`, `recipient.id`, janela de 24 horas;
  - private reply: `POST /{ig-id}/messages`, `recipient.comment_id`,
    janela de 7 dias, uma por comentário;
  - resposta pública: `POST /{comment-id}/replies`.
  - `/me` no Unified Login é o usuário do sistema, nunca a conta do
    Instagram; por isso o ID da conta vai no caminho.
- Webhook: objeto `instagram`, verificação GET com verify token, assinatura
  `X-Hub-Signature-256` (HMAC SHA-256 com o segredo do app Meta), ingestão
  idempotente de directs (`entry.messaging`) e comentários
  (`entry.changes`, campos `comments`/`live_comments`).
- Sem renovação de token: token de usuário do sistema configurado para
  nunca expirar. Configurações → Instagram mostra “token sem expiração” e
  botão **Reconectar** (novo login substitui o token). Linhas antigas do
  Instagram Login não são renovadas; reconectar resolve.

## Variáveis de ambiente no servidor

Definir na Netlify, nunca no cliente e nunca no chat:

```text
INSTAGRAM_APP_ID=<id do app Meta CRM Hugo Almeida>
INSTAGRAM_APP_SECRET=<segredo do app Meta>
INSTAGRAM_CONFIG_ID=<id da configuração Unified Login>
INSTAGRAM_REDIRECT_URI=https://wacrm-b5ho.netlify.app/api/instagram/callback
INSTAGRAM_WEBHOOK_VERIFY_TOKEN=<valor gerado, igual ao da Meta>
```

`INSTAGRAM_CONFIG_ID` não é segredo, mas fica no servidor por simplicidade.
`ENCRYPTION_KEY` já existente criptografa o token em repouso. Copiar o
segredo do app direto do painel da Meta para a Netlify, sem passar pelo chat.

## Passos exatos no painel da Meta

App existente: **CRM Hugo Almeida** (portfólio Hugo Almeida). Não criar app
novo e não mexer na configuração do WhatsApp.

1. **Use cases → Manage messaging & content on Instagram → Customize →
   API setup with Unified login**.
2. Em **Configure your app**, criar/editar a configuração:
   - Token: **System-user access token**, expiração **Never**;
   - Assets: somente **Instagram accounts** (obrigatório). Remover ad
     accounts e qualquer outro asset;
   - Permissões somente:
     - `instagram_basic`
     - `instagram_manage_messages`
     - `instagram_manage_comments`
   - Remover da configuração padrão: `ads_management`, `ads_read` e
     `instagram_content_publish`.
3. Salvar, selecionar **Use this configuration** e copiar o `config_id`
   para `INSTAGRAM_CONFIG_ID` na Netlify.
4. Em **Redirect URL**, salvar exatamente:
   `https://wacrm-b5ho.netlify.app/api/instagram/callback`
5. Em **Configure webhooks** (objeto Instagram do app):
   - Callback URL: `https://wacrm-b5ho.netlify.app/api/instagram/webhook`
   - Verify token: mesmo valor de `INSTAGRAM_WEBHOOK_VERIFY_TOKEN`;
   - Campos: `messages`, `messaging_postbacks`, `messaging_seen`,
     `message_reactions`, `comments`, `live_comments`.
   - A verificação só passa depois do deploy com as variáveis definidas.
6. Adicionar `@hugoalmeida_j` como **Instagram Tester** do app e aceitar o
   convite na conta do Instagram (necessário no Standard Access).
7. Garantir que `@hugoalmeida_j` é conta profissional e está no portfólio
   empresarial Hugo Almeida (Business settings → Accounts → Instagram
   accounts). Sem Página do Facebook.
8. Na conta do Instagram, ativar **Allow access to messages** nas
   configurações de mensagens; sem isso, chamadas de mensagem falham.

## Standard Access x Advanced Access

Ao salvar a configuração, o app recebe **Standard Access**: funciona com
pessoas que têm papel no app (ex.: Instagram Tester). Para a conta do
próprio Hugo, com tester aceito, isso deve bastar para conectar e testar,
sem App Review. Para contas de terceiros sem papel no app, a Meta exige
**Advanced Access** por permissão via App Review, app em modo Live e,
conforme o campo de webhook (ex.: comentários), verificação da empresa.
Não prometer produção para terceiros antes disso; e não prometer nem a
conta do Hugo antes do teste real de direct/comentário.

## Limitações

### Pedidos de mensagem

O webhook não expõe de forma confiável se um direct começou na aba
Principal ou em Pedidos. O código grava
`instagram_is_message_request = NULL` quando a Meta não informa; não
inventa classificação. Directs entregues ao app entram como Instagram, sem
rótulo garantido de pedido. Pedidos não entregues continuam só no app do
Instagram — por isso a checagem manual/assistida continua necessária na
dúvida, e Hugo deve ser avisado se faltar resposta.

### Descoberta da conta

`assigned_instagram_accounts` pode voltar vazio quando a conta está no
mesmo portfólio dono do app. O fallback por `granular_scopes` cobre o caso
em que a Meta nomeia o asset ali; se os dois vierem vazios, a conexão falha
com mensagem clara e nada é salvo.

## Ordem de publicação

1. Revisar o diff local e rodar testes/build.
2. Aplicar a migration 076 no Supabase de produção.
3. Configurar a Meta (passos acima) e definir as cinco variáveis
   `INSTAGRAM_*` na Netlify.
4. Deploy no projeto Netlify existente.
5. Verificar o webhook no painel da Meta.
6. Hugo aceita o convite de tester, ativa acesso a mensagens e clica em
   **Conectar Instagram** em Configurações → Instagram, selecionando o
   portfólio e somente `@hugoalmeida_j`.
7. Testar com outra conta: direct, comentário, rascunho GPT sem enviar,
   resposta de direct aprovada, resposta pública aprovada e private reply
   dentro de 7 dias.
8. Só depois avaliar Advanced Access/App Review, se necessário.
