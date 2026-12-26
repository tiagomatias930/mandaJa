# MandaJa — Carteira Digital de Poupança

PWA de carteira digital para depósitos mensais de poupança em **kwanza (AOA)**, com pagamentos recebidos através da **[WiPay](https://developer.wipay.ao/)** e um painel administrativo web.

## O que está incluído

### App do utilizador (PWA em `/`)
- Registo e login.
- Depósito mensal com pagamento via WiPay (gateway alojado).
- Consulta de saldo e extrato com estado de cada depósito.
- Contador de dias restantes para o levantamento.
- **Notificações na app**: histórico de avisos de depósitos, lembretes e alterações de levantamento, com contador de não lidas (sino no topo).
- **Perfil completo**: editar nome/email/telemóvel, alterar palavra-passe e activar/desactivar notificações na app e e-mails de lembrete.
- Instalável no telemóvel (`manifest.webmanifest` + service worker), com interface offline e último estado sincronizado disponível em modo de leitura.
- Os valores monetários aceitam separador de milhares (por exemplo, `1.000,00 AOA`).

### Meu Orçamento (Módulo em `/orcamento`)
- Acedido através do atalho **Meu Orçamento** na Home da carteira (`/application`).
- **Acesso exclusivo para contas verificadas**: apenas utilizadores autenticados e com e-mail verificado (`emailVerified !== false`) acedem ao painel e às APIs `/api/me/budgets/*`.
- **Isolamento estrito entre utilizadores**: cada consulta e alteração é validada por `userId === user.id` a partir do token `mandaja_session`. Nenhum utilizador pode aceder ao painel orçamental de outro utilizador.
- **Resumo**: saldo livre para gastar (descontando despesas e micro-sobras), total gasto, renda considerada, saldo intocável (carteira MandaJá), gráfico de barras diário, distribuição por categoria e registo rápido.
- **Envelopes**: gestão de limites mensais por categoria (`fixed`, `cap`, `family_aid`, `personal`, `savings`) com alertas automáticos em `80%` e `100%` e modelos prontos (*Só as minhas contas*, *Ajudo familiares*, *Sustento mais de uma casa*).
- **Poupar (ligado ao depósito real MandaJá)**: ajuste de percentagem (`1%–20%`), arredondamento virtual (micro-sobras), projeção 50/50 (Poupança Constante / Emergência) e botão **Depositar no MandaJá** que abre o pagamento WiPay já pré-preenchido com o valor calculado. Após confirmação, o pagamento reflete automaticamente na carteira e no painel orçamental.
- **Escudo Anti-Impulso**: lista **A Receber** (só conta após confirmação) e **Pausa de Reflexão de 24h** para pedidos da Poupança Constante com contagem decrescente em tempo real.

Veja o guia completo em [docs/MANDAJA_E_PAINEL_ORCAMENTAL.docx](./docs/MANDAJA_E_PAINEL_ORCAMENTAL.docx) (também disponível em [Markdown](./docs/MANDAJA_E_PAINEL_ORCAMENTAL.md)).

### Painel administrativo (web em `/admin/`)
- KPIs: total poupado, depósitos confirmados/pendentes/recusados, utilizadores activos/bloqueados, taxa de conversão e volume do mês.
- Definir a **data de levantamento**, apresentada a todos os utilizadores. Os pagamentos de levantamento são enviados pela WiPay para IBAN angolano.
- Definir o **dia mensal do depósito** e a data de levantamento para todos os utilizadores.
- **Bloquear/desbloquear** utilizadores individualmente e suspensão global de acesso.
- Tabelas de utilizadores e de todas as transacções.
- **Lembretes mensais**: definir o dia e a hora (Africa/Luanda) em que o app envia e-mail e aviso na app para o utilizador fazer o depósito. Envio manual de teste e histórico de envios. E-mails entregues via **Resend**.

### Integração WiPay
- OAuth2 `client_credentials`: `POST /v1/credentials/token` com os scopes `payment` (1 h) e `signature` (24 h).
- `POST /v1/hosts/payments` com `redirect: 'manual'` — lê o `location` do `303` e encaminha o navegador para o checkout alojado.
- Callback `POST /api/webhooks/wipay` com verificação **HMAC-SHA-256** do cabeçalho `signature` sobre o corpo em bruto.
- Idempotência: callbacks repetidos não creditam o saldo duas vezes.
- **O `client_secret` fica apenas no servidor** — nunca é enviado para o browser ou para a PWA.

## Como arrancar

Requer **Node.js 20.9+** e dependências npm. A app usa Next.js no frontend e na API; localmente, `next-server.js` mantém compatibilidade com o servidor Node actual.

```bash
npm install
npm run dev        # desenvolvimento em http://localhost:3000
npm run build
npm start          # produção em http://localhost:3000 (após build)
```

- App (PWA): <http://localhost:3000/>
- Meu Orçamento: <http://localhost:3000/orcamento>
- Admin: <http://localhost:3000/admin/>

No primeiro arranque é criada a conta administrativa definida no `.env`:

| Perfil | Email | Palavra-passe |
| --- | --- | --- |
| Administrador | `ADMIN_EMAIL` | `ADMIN_PASSWORD` |

> **Segurança:** altere `JWT_SECRET` e a palavra-passe do administrador antes de expor o serviço à internet.

## Configurar as credenciais da WiPay

O **user-id** que a WiPay enviou corresponde ao `client_id` (começa por `wp_`). Edite o `.env`:

```env
WIPAY_CLIENT_ID=wp_oooo_client_id
WIPAY_CLIENT_SECRET=WPS_oooo_client_secret
PUBLIC_URL=https://o-seu-dominio.ao
```

A WiPay usa o mesmo host para sandbox e produção — o ambiente é escolhido pelas credenciais.

### Callback

A URL de callback é enviada em cada pedido e aponta para:

```
https://o-seu-dominio.ao/api/webhooks/wipay
```

Em desenvolvimento pode expor o servidor local com um túnel (ex.: `ngrok http 3000`) e colocar essa URL em `PUBLIC_URL`. O endpoint responde `2xx` imediatamente após gravar o resultado e rejeita assinaturas inválidas com `401`.

### Números de teste (sandbox)

| Número | Resultado |
| --- | --- |
| `900000000` | Pagamento aceite |
| `900002004` | Tempo esgotado |
| `900003000` | Utilizador recusou |
| Qualquer outro `9xxxxxxxx` | Erro do processador |

## Configurar os lembretes por e-mail (Resend)

No painel **Admin → Notificações** defina:

- dia do mês e hora (fuso `Africa/Luanda`) do envio automático;
- assunto e mensagem do e-mail (`{name}`, `{balance}`, `{date}`, `{method}` são substituídos);
- activar/desactivar o lembrete.

O agendador verifica a cada minuto e envia **uma vez por mês** a todos os utilizadores activos que tenham o e-mail activo nas preferências. O botão **“Enviar lembrete agora”** envia imediatamente para testar, sem marcar o mês como enviado.

Chave da API (server-side):

```env
RESEND_API_KEY=re_...
RESEND_FROM=MandaJa <poupanca@mandaja.ao>
```

Sem `RESEND_API_KEY`, o envio de e-mails fica indisponível e o painel indica a configuração necessária. Em produção, verifique o domínio usado em `RESEND_FROM` na Resend.

## Metas, levantamentos e notificações push

- Em **Metas**, crie uma meta com valor-alvo, depósito previsto e periodicidade diária, semanal ou mensal. Os depósitos associados actualizam o progresso quando a WiPay confirma o pagamento; a periodicidade não faz cobranças automáticas.
- Em **Levantamentos**, submeta um pedido até ao saldo disponível e indique um IBAN angolano. No dia configurado, utilizadores com saldo recebem um aviso in-app, por e-mail e por push quando configurado. O administrador aprova ou recusa cada pedido com justificação; a aprovação envia o cashout para a WiPay. A WiPay envia o resultado final num callback assinado.
- A WiPay envia cashouts para IBAN bancário, não para Multicaixa Express, PayPay, Unitel Money ou Afrimoney. Em produção, a conta merchant precisa de receber liquidações na carteira Pay4All e ter os cashouts activos no portal WiPay.
- As notificações push são entregues pelo service worker quando o utilizador as activa. Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` no servidor. Gere as chaves com `npx web-push generate-vapid-keys`.
- A política de privacidade e os termos iniciais estão em `/legal`; devem ser completados com os dados oficiais da entidade antes de uso comercial.

Um pedido real só aparece como pago depois do callback final da WiPay; uma resposta `202` significa apenas que foi colocado na fila. A conta de produção precisa de ter cashouts configurados e activos no portal WiPay.

## Estrutura

```
app/                      rotas Next.js, /application, /orcamento e interface legal
core/                     autenticação, persistência, WiPay, notificações e API interna
modules/                  orçamento (/orcamento), metas, levantamentos e subscrições push
docs/                     documentação funcional e técnica
public/                   PWA, service worker, estilos e ícones
admin/                    painel administrativo web
next-server.js            servidor Next.js com encaminhamento para a API privada
scripts/                  gerar ícones, reiniciar dados, teste de fumo
supabase/migrations/       esquema PostgreSQL versionado
```

## Supabase e Vercel

O backend suporta PostgreSQL Supabase através de `DATABASE_URL` ou `POSTGRES_URL`; localmente, sem estas variáveis, continua a usar `data/db.json`. Aplique as migrações com `npx supabase db push --remote`; a migração mais recente elimina as contas e notificações de demonstração da versão anterior. O modo offline guarda localmente o último estado sincronizado deste utilizador e é apenas de leitura; a primeira ligação e todas as operações financeiras precisam de internet. Faça uma cópia do JSON e importe os dados com `npm run db:import -- ./data/db.json`. O importador recusa substituir registos existentes, excepto com `--overwrite`. Leia [VERCEL.md](./VERCEL.md) para os passos e configuração completos. Não exponha credenciais da base de dados no frontend.

## Comandos úteis

```bash
npm start                 # arrancar
npm run dev               # arrancar Next.js em desenvolvimento
npm run build             # criar build de produção
npm run icons             # regenerar ícones PWA
npm run reset             # apagar dados e voltar ao estado inicial
node scripts/smoke-test.js        # teste de ponta a ponta da API
node scripts/notification-test.js # notificações, perfil e lembretes
```

## Notas de produção

- Sirva sempre por **HTTPS** (obrigatório para PWA e para a WiPay).
- Defina `JWT_SECRET` e credenciais administrativas fortes antes de expor o serviço à internet.
- `data/db.json` continua adequado para desenvolvimento local; em produção Vercel configure Supabase PostgreSQL e siga `VERCEL.md`.
- Nunca exponha `.env` nem o `client_secret` ao frontend.
