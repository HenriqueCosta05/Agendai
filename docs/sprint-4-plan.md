---
description: Plano da Sprint 4, separando o que é código testável localmente do que depende de contas do dono, com as decisões tomadas onde o documento não fala.
---

# Sprint 4: plano e decisões

Plano escrito antes do código e conferido no fim da sprint. Os [requisitos](sprint-4-requirements.md) mandam.

## O que é código e se testa na máquina

1. RLS: papéis próprios para a API e o worker, `app.tenant_id` definido dentro de cada transação, testes com esses papéis (RNF-14, RNF-31).
2. `/health` e `/ready` (parte do RNF-11).
3. Endpoint de drenagem com token OIDC e teto global de e-mail (RNF-30).
4. Rate limit por tenant e `/metrics` fechado em produção (RNF-13).
5. Webhook de pagamento simulado (RF-16) e relatório de ocupação (RF-17).
6. Trace da requisição até o envio, métricas OTLP e Sentry sem dados pessoais (parte do RNF-15).
7. Testes de rotação do refresh token e do aceite fora do prazo (RNF-16, RNF-32).
8. gitleaks na CI (parte do RNF-12), workflow de deploy inativo, scripts de infraestrutura, regras de alerta e `docs/runbook.md`.

## O que depende de conta, credencial ou custo do dono

| Item | Requisito |
| --- | --- |
| Projeto GCP com billing, Cloud Run, Artifact Registry e Workload Identity Federation | RNF-10, RNF-11 |
| Secret Manager com os valores reais | RNF-12 |
| Cloud Scheduler chamando o endpoint de drenagem | RNF-30 |
| Postgres gerenciado (Neon ou Cloud SQL) com os dois logins | RNF-14 |
| Grafana Cloud (traces, métricas, dashboard e alerta) e Sentry | RNF-15 |
| Orçamento de US$ 10 no billing | RNF-17 |
| Teste k6 durante um deploy e URL pública com Swagger | RNF-11, Definition of Done |

Nenhum desses recursos é criado pelo trabalho desta sprint.

## Ordem de deploy do RLS

O código que define o tenant entra antes da migration que liga o RLS, em commits separados. A revisão com o código novo funciona com e sem RLS, então o rollback depois da migration continua possível. Uma revisão anterior a esse código não funciona com RLS ligado.

## Decisões onde o documento não fala

- **Pagamento.** Um provedor fictício, com um segredo único, informa `payment.succeeded` ou `payment.failed` para uma reserva. A reserva ganha `payment_status`. Um pagamento confirmado não volta a falhar. Nada mais muda: a reserva não é cancelada nem confirmada pelo pagamento.
- **Ocupação.** Minutos ocupados dividido por minutos disponíveis. Disponível é a grade menos os bloqueios. Ocupado são reservas individuais confirmadas, concluídas ou com falta, e aulas, contados só dentro do disponível.
- **Taxa de falta.** `(no_show + late_cancel) / (completed + no_show + late_cancel)`. Reserva sem presença registrada não entra.
- **Teto global de e-mail.** 100 notificações em 24 horas por padrão, porque o cadastro é aberto e não verifica o e-mail.
- **Rate limit em memória.** O Cloud Run fica com no máximo uma instância. Com mais instâncias, cada uma conta o limite inteiro.
