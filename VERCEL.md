# Vercel + Supabase

## Estado da integração

A aplicação tem uma API Next.js em `/api/*` e uma camada PostgreSQL opcional. Sem `DATABASE_URL` ou `POSTGRES_URL`, o desenvolvimento local continua a usar `data/db.json`. Na Vercel, configure a ligação à Supabase para que a API nunca dependa de disco efémero.

O estado da aplicação continua a ser apresentado à API através do formato existente, mas é lido e gravado no PostgreSQL dentro de transacções. Um advisory lock impede duas instâncias serverless de sobrescreverem alterações simultâneas. As tabelas têm RLS activo e não têm políticas de leitura pública; a API usa credenciais server-side.

## 1. Criar e ligar a Supabase

1. Crie o projecto Supabase e guarde o Project Reference e a palavra-passe da base de dados.
2. Obtenha no painel a URL do **Transaction Pooler**. Para integração Vercel Marketplace, use a variável `POSTGRES_URL` que a integração injecta.
3. Não coloque essa URL em `NEXT_PUBLIC_*`, no código ou no Git.

## 2. Aplicar o esquema

Instale a Supabase CLI, autentique-se e ligue o repositório ao projecto:

```sh
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push --remote
```

Antes do último comando, confirme que o `Target` apresentado é o projecto certo. A migração em `supabase/migrations/20261217000100_create_mandaja_schema.sql` cria as tabelas da app, activa RLS e não cria políticas públicas.

## 3. Fazer cópia e importar `data/db.json`

Faça uma cópia de segurança local antes de importar. Em seguida, configure `DATABASE_URL` no ambiente local com o URL transaction pooler e execute:

```sh
npm install
npm run db:import -- ./data/db.json
```

O importador recusa uma base que já contenha utilizadores, depósitos ou levantamentos. `--overwrite` substitui todos os dados MandaJa da base e deve ser usado apenas depois de uma cópia segura e revisão explícita:

```sh
npm run db:import -- ./data/db.json --overwrite
```

A importação inclui utilizadores e palavras-passe com hash, depósitos, metas, levantamentos, notificações, subscrições push, definições, metadados e histórico de e-mail. O ficheiro original não é alterado.

## 4. Variáveis de ambiente na Vercel

Em **Project → Settings → Environment Variables**, configure pelo menos para Production:

- `DATABASE_URL_POOLED` (preferida), `POSTGRES_URL` ou `DATABASE_URL` (use sempre o transaction pooler na Vercel).
- `JWT_SECRET`: segredo aleatório forte; mantenha-o igual em todos os deployments que servem a app.
- `PUBLIC_URL`: domínio HTTPS público da app, usado nos retornos e callbacks WiPay.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`.
- `SEED_DEMO=false` em produção.
- `MOCK_WIPAY=true` e `MOCK_WIPAY_CASHOUT=true` durante a validação inicial.
- `WIPAY_CLIENT_ID`, `WIPAY_CLIENT_SECRET`, `WIPAY_BASE_URL` quando activar a WiPay.
- `RESEND_API_KEY`, `RESEND_FROM`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` quando activar e-mail e push.
- `CRON_SECRET`, um segredo aleatório, para proteger a rota agendada.

Não configure `API_BASE_URL` quando quiser usar a API Next.js incluída. Essa variável continua disponível para encaminhar API e painel a um backend externo.

## 5. Deploy e validação

1. Faça commit e envie o código ao Git remoto ligado à Vercel.
2. Confirme que o projecto usa a raiz do repositório, Next.js e `npm run build`.
3. Configure variáveis separadas para Preview e Production. Não ligue Preview à base de dados de produção; use um projecto/branch Supabase próprio.
4. Faça deploy primeiro em Preview e valide registo, login, leitura de saldo, metas, notificações e painel admin.
5. Valide depósitos e levantamentos somente com mocks/sandbox. Não active operações financeiras reais até confirmar callbacks assinados e reconciliação na base.
6. Abra `https://<dominio-vercel>/api/health`: a resposta deve indicar `database: connected` e `schema: ready`. `missing_migrations` significa que a ligação funciona, mas o passo 2 ainda não foi aplicado. `DATABASE_AUTH_FAILED` indica problema com a variável de ligação no ambiente Production.

## 6. Notificações agendadas

Quando `DATABASE_URL` está activa, o timer persistente local é desactivado. A rota `GET /api/cron/notifications` executa os lembretes e avisos de levantamento e exige `Authorization: Bearer <CRON_SECRET>`.

O agendamento da Vercel depende do plano e da frequência configurada. A configuração actual do lembrete permite escolher a hora; para cumprir horários arbitrários, use um plano/agendador que invoque a rota com frequência adequada. No plano Hobby, os Cron Jobs podem executar no máximo uma vez por dia. Configure a hora do job em UTC (Luanda é UTC+1) e valide atrasos e repetição antes de activar e-mails reais.

## Voltar ao ficheiro local

Se `DATABASE_URL` e `POSTGRES_URL` não estiverem definidos, o servidor local lê e grava `data/db.json` como antes. Não alterne entre ambientes sem exportar e importar dados de forma explícita.
