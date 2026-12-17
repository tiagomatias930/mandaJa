# Preparação de deploy na Vercel

## Arquitectura necessária

A Vercel serve a interface Next.js. As rotas `/api/*` e `/admin/*` são encaminhadas por `API_BASE_URL` para o servidor Node persistente. Esse servidor continua responsável pela API, WiPay, notificações agendadas e `data/db.json`.

Não execute a API actual como função Vercel: os saldos e transacções são guardados em ficheiro, mas o sistema de ficheiros das funções Vercel é só de leitura (excepto `/tmp`, que não é persistente). A app também depende de um processo Node contínuo para o agendador. Para manter tudo dentro da Vercel seria necessário migrar a persistência para uma base de dados e o agendamento para Vercel Cron antes de expor operações financeiras.

## Vercel

1. Importe o repositório como um projecto Next.js. Use a raiz do repositório, o comando `npm run build` e a versão Node 20.x ou superior.
2. Configure `API_BASE_URL` com a origem HTTPS do backend, sem caminho final, por exemplo `https://api.example.com`.
3. Defina as variáveis de ambiente para Production, Preview e Development conforme necessário. Faça um novo deploy depois de alterar `API_BASE_URL`, porque a configuração de rewrites é lida durante o build.
4. Confirme que `/`, `/admin/` e `/api/auth/login` são servidos pelo domínio Vercel. Os pedidos de API e administração devem chegar ao backend através dos rewrites em `next.config.js`.

## Backend Node persistente

Execute este mesmo repositório num serviço Node de longa duração, com armazenamento persistente montado no directório `data/`. O comando de arranque é `npm start`; o processo deve permanecer activo. Não use armazenamento efémero nem várias réplicas para `data/db.json`.

Configure no backend:

- `PUBLIC_URL`: URL HTTPS da app Vercel, usada nos retornos e callbacks WiPay.
- `JWT_SECRET`: segredo aleatório longo, exclusivo de produção.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `ADMIN_NAME`: credenciais administrativas fortes.
- `SEED_DEMO=false`: impede criar contas e dados de demonstração.
- `MOCK_WIPAY=true` e `MOCK_WIPAY_CASHOUT=true` inicialmente. Só desactive os mocks depois de confirmar as credenciais e o callback HTTPS da WiPay.
- Credenciais WiPay, Resend e VAPID, se estes serviços forem activados.

O backend deve aceitar tráfego HTTPS de entrada e o endereço `PUBLIC_URL` deve permanecer estável. A callback configurada para a WiPay será `https://<dominio-vercel>/api/webhooks/wipay`, que a Vercel encaminha ao backend.

## Limitação pendente para Vercel-only

O projecto ainda não está pronto para executar API, dados e agendamentos apenas na Vercel. Para isso, é necessário substituir `core/store.js` por persistência transaccional externa (por exemplo, PostgreSQL) e mover `core/notifications.js` para uma função de cron. Até essa migração, mantenha o backend Node persistente separado e não processe pagamentos com uma instância sem disco durável.
