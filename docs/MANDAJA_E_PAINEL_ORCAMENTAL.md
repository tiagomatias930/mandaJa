# Guia Completo — MandaJá e Painel Orçamental (`/orcamento`)

Este documento explica como funcionam em conjunto a **Carteira Digital MandaJá** (`/application`) e o módulo **Meu Orçamento** (`/orcamento`), incluindo arquitetura, fluxo de depósitos via WiPay, regras de segurança e esquema Supabase.

---

## 1. Visão Geral

O **MandaJá** é composto por duas experiências integradas na mesma aplicação Next.js, com **uma única base de dados Supabase/PostgreSQL**, **uma única autenticação JWT** e **um único gateway de pagamentos (WiPay)**:

| Área | Rota | Objetivo principal |
| --- | --- | --- |
| **Landing & Legal** | `/`, `/legal` | Apresentação do produto, termos e privacidade |
| **Carteira Digital (PWA)** | `/application` | Depósitos via WiPay, saldo intocável, metas, extrato, levantamentos por IBAN, perfil e notificações |
| **Meu Orçamento** | `/orcamento` | Controlo mensal de renda, envelopes com alertas, micro-poupança ligada ao depósito real e Escudo Anti-Impulso (24h) |
| **Painel Administrativo** | `/admin` | KPIs, aprovação de levantamentos, gestão de utilizadores, lembretes mensais (Resend) e suspensão de acesso |

---

## 2. Como Funciona o Painel Orçamental (`/orcamento`)

O módulo está organizado em **4 separadores** pensados para responder a uma pergunta simples: *"Quanto posso gastar hoje sem prejudicar o meu futuro?"*

### 2.1 Resumo
- **Livre para gastar**: renda considerada no mês menos as despesas já registadas e menos as micro-sobras acumuladas.
- **Total gasto**: soma de todas as saídas registadas no mês selecionado.
- **Renda considerada**:
  - Modo **Salário fixo**: usa o salário mensal base definido em **Poupar → Perfil de renda**.
  - Modo **Renda variável**: usa apenas os ganhos confirmados no mês.
- **Intocável (Carteira)**: saldo real disponível na carteira **MandaJá** (`depósitos aceites − levantamentos ativos`).
- **Gráficos**:
  - *Saídas do mês*: barras verticais com a evolução diária das despesas.
  - *Gastos por Categoria*: distribuição percentual entre os tipos de envelope (`Fixo`, `Teto / Variável`, `Auxílio Familiar`, `Cuidados Pessoais`, `Poupança`).
- **Registo rápido**: permite lançar rapidamente uma **Saída**, um **Ganho de hoje** ou um valor **A Receber**.

### 2.2 Envelopes
Os envelopes separam o dinheiro do mês por finalidade e prioridade (`Essencial`, `Compromisso`, `Flexível`):
- Categorias suportadas: `fixed`, `cap`, `family_aid`, `personal`, `savings`.
- **Alertas automáticos** (notificações in-app):
  - **80%**: aviso preventivo (*Atenção ao limite*).
  - **100%**: alerta de limite atingido (*Limite atingido*).
- **Cartões de resumo por estado**: *Total envelopes*, *Excedidos (100%)*, *Atenção (80%+)* e *Controlados*.
- **Modelos prontos** (criação em 1 clique):
  1. *Só as minhas contas*
  2. *Ajudo familiares*
  3. *Sustento mais de uma casa*

### 2.3 Poupar (Integração Direta com o Depósito MandaJá)
Em **Poupar**, o utilizador ajusta:
- **Taxa de poupança (`1%` a `20%`)**: calcula automaticamente o valor mensal a poupar e sugere a divisão **50/50** entre *Poupança Constante* e *Reserva de Emergência*.
- **Arredondamento virtual (micro-sobras)**: opcional (`0`, `100`, `500` ou `1.000 AOA`). A cada despesa registada, o troco é somado ao saldo virtual de micro-sobras sem debitar automaticamente a carteira.
- **Perfil de renda**: alterna entre *Salário fixo mensal* e *Renda variável / diária*.

#### Fluxo do botão "Depositar no MandaJá"
```mermaid
flowchart LR
  A["/orcamento (Poupar)<br/>Ajusta taxa % ou micro-sobras"] --> B["POST /api/me/budgets/savings-deposit-intent<br/>Cria registo MBO-... (pending)"]
  B --> C["/application?screen=deposit<br/>Valor pré-preenchido + ref MBO-..."]
  C --> D["POST /api/deposits<br/>Checkout WiPay"]
  D --> E["Webhook / Reconciliação WiPay<br/>applyResult() na mesma transação"]
  E --> F["Saldo da Carteira + Histórico<br/>em /orcamento atualizados"]
```

1. Ao clicar em **Depositar [valor] no MandaJá** (poupança calculada ou micro-sobras), é criado um registo pendente em `public.budget_deposit_intents` com referência única `MBO-...`.
2. O utilizador é redirecionado para `/application?screen=deposit` com o valor já preenchido e o aviso **Depósito vindo do Meu Orçamento**.
3. Ao confirmar o pagamento na WiPay (`applyResult` em `core/payments.js`), **na mesma transação PostgreSQL**:
   - o depósito fica `accepted` e entra no saldo da carteira MandaJá;
   - o pedido `MBO-...` passa para `accepted` na tabela *Depósitos enviados para o MandaJá*;
   - o `totalConverted` aumenta (e `virtualBalance` é deduzido se a origem for `micro_savings`);
   - se existir um envelope do tipo `savings`, é registada automaticamente a entrada correspondente do mês.
4. O utilizador volta automaticamente para `/orcamento?tab=poupar` com os saldos sincronizados.

### 2.4 Escudo Anti-Impulso
- **A Receber**: valores incertos ou futuros (ex.: comissões, reembolsos). **Não entram** na renda considerada nem no *Livre para gastar* até o utilizador clicar em **Confirmar**.
- **Pausa Anti-Impulso (24h)**:
  - Pedidos ligados à **Poupança Constante** entram obrigatoriamente em `cooling_off` por **24 horas**, com contador decrescente em tempo real.
  - O utilizador pode **Cancelar e poupar** a qualquer momento.
  - O botão **Prosseguir** só é libertado após terminar a pausa (e o servidor valida novamente o prazo, retornando `409 REFLECTION_ACTIVE` se tentado antes).
  - Pedidos da **Reserva de Emergência** ficam prontos de imediato (`ready`).

---

## 3. Regras de Segurança e Isolamento

1. **Apenas contas verificadas**:
   - Todas as rotas `/api/me/budgets/*` usam `requireVerifiedBudgetUser(ctx)`.
   - Utilizadores sem sessão recebem `401 UNAUTHORIZED` e são encaminhados para o login em `/application`.
   - Contas com `emailVerified === false` recebem `403 EMAIL_NOT_VERIFIED` e veem o ecrã de bloqueio **Conta não verificada**.
   - Contas bloqueadas pelo admin recebem `423 ACCOUNT_BLOCKED`.
2. **Isolamento estrito entre utilizadores (Multi-Tenant)**:
   - O `userId` é sempre extraído exclusivamente do token JWT `mandaja_session` (`claims.sub`) validado no servidor.
   - Qualquer `userId` enviado no corpo, query string ou cabeçalho é ignorado.
   - Todas as leituras, edições, eliminações, confirmações de *A Receber*, pausas de reflexão e depósitos validam `registro.userId === user.id`. Tentar aceder ao ID de outro utilizador retorna `404` / `400`.
3. **Integridade financeira**:
   - A confirmação de pagamentos WiPay é **idempotente** — callbacks repetidos nunca creditam o saldo ou atualizam o orçamento duas vezes.
   - Toda a persistência no Supabase corre dentro de transação com `pg_advisory_xact_lock(7271843201)`.

---

## 4. API REST do Módulo de Orçamento

Todas as rotas exigem cookie `mandaja_session` (ou `Authorization: Bearer <token>`) de uma conta verificada:

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/me/budgets/templates` | Lista os 3 modelos prontos de orçamento |
| `GET` | `/api/me/budgets/summary?month=AAAA-MM` | Resumo completo do mês, gráficos, envelopes e depósitos |
| `PUT` | `/api/me/budgets/profile` | Define renda `fixed` / `variable` e salário base |
| `POST` | `/api/me/budgets/apply-template` | Aplica um modelo pronto de envelopes |
| `POST` | `/api/me/budgets/envelopes` | Cria um novo envelope |
| `PATCH` | `/api/me/budgets/envelopes/:id` | Atualiza um envelope do próprio utilizador |
| `DELETE` | `/api/me/budgets/envelopes/:id` | Remove um envelope e respetivos registos |
| `POST` | `/api/me/budgets/entries` | Regista `expense`, `income` ou `expected` |
| `DELETE` | `/api/me/budgets/entries/:id` | Remove um registo e reverte micro-sobra se existir |
| `POST` | `/api/me/budgets/entries/:id/confirm-income` | Converte *A Receber* em `income` confirmado |
| `PUT` | `/api/me/budgets/micro-savings` | Configura taxa (`1%–20%`), arredondamento, mínimo e teto |
| `POST` | `/api/me/budgets/savings-deposit-intent` | Cria pedido `MBO-...` e devolve URL de depósito MandaJá |
| `POST` | `/api/me/budgets/reflection-withdrawal` | Inicia pausa de reflexão de 24h (ou emergência imediata) |
| `POST` | `/api/me/budgets/reflection-withdrawal/:id/cancel` | Cancela o pedido e protege a poupança |
| `POST` | `/api/me/budgets/reflection-withdrawal/:id/proceed` | Conclui o pedido após expirar a pausa de 24h |

---

## 5. Tabelas Supabase Utilizadas

| Tabela | Função |
| --- | --- |
| `public.app_users` | Contas de utilizadores, `emailVerified` e `budgetProfile` (JSONB) |
| `public.deposits` | Depósitos WiPay (inclui `budgetRef` e `budgetSource` quando vindos de `/orcamento`) |
| `public.withdrawals` | Levantamentos bancários via IBAN |
| `public.goals` | Metas de poupança de longo prazo |
| `public.budgets` | Envelopes mensais de cada utilizador (`user_id` FK com `ON DELETE CASCADE`) |
| `public.budget_entries` | Movimentos (`expense`, `income`, `expected`) indexados por `(user_id, created_at desc)` |
| `public.budget_deposit_intents` | Intenções de depósito `MBO-...` ligadas aos pagamentos reais do MandaJá |
| `public.notifications` | Notificações in-app (depósitos, limites 80%/100%, pausas 24h, lembretes) |

---

## 6. Ficheiros Principais

- **Backend do orçamento**: `modules/budgets/routes.js`
- **Registo de rotas**: `core/register-routes.js`
- **Store Supabase/JSON**: `core/store.js`
- **Sincronização de depósitos WiPay → Orçamento**: `core/payments.js`, `core/routes/user.js`
- **Autenticação e verificação de conta**: `core/auth.js`
- **Frontend `/orcamento`**: `app/orcamento/page.js`, `app/orcamento/OrcamentoApp.js`, `app/orcamento/orcamento.css`
- **Atalho e banner no app principal**: `public/index.html`, `public/app.js`
