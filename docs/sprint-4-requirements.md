---
description: Requisitos da Sprint 4 do Agendaí, com o critério de aceite de cada um e a Definition of Done, copiados do documento do projeto.
---

# Sprint 4: requisitos

Cópia da seção "Sprint 4" do documento de requisitos do projeto, feita em 2026-12-11. Se o documento original mudar, atualize esta página.

A Sprint 4 fecha quando a API está numa URL pública e os 13 requisitos abaixo passam. O foco sai das funcionalidades e vai para operação e segurança.

| ID | Requisito | Critério de aceite |
| --- | --- | --- |
| RF-16 | POST /webhooks/payments com assinatura HMAC, tolerância de 5 min no timestamp e processamento idempotente | Assinatura inválida: 401. Timestamp velho (replay): 401. Mesmo evento duas vezes: processado uma vez |
| RF-17 | GET /metrics/occupancy retorna ocupação e taxa de falta por unidade e período, só para admin | Valores batem com um cenário de seed calculado à mão; cliente: 403 |
| RNF-10 | Deploy no Cloud Run pelo GitHub Actions a cada merge na main, com migrations antes do deploy | Rollback para a revisão anterior em um comando, documentado no runbook |
| RNF-11 | /health (liveness) e /ready (checa o banco); deploy sem downtime | Deploy durante um k6 leve não gera nenhum 5xx |
| RNF-12 | Segredos no Secret Manager; varredura de segredos no CI (gitleaks) | Um segredo de teste commitado faz o CI falhar |
| RNF-13 | Rate limit por IP e por tenant | Acima do limite: 429 com header Retry-After |
| RNF-14 | Row Level Security por tenant_id, setado na transação (SET LOCAL app.tenant_id) | Query sem tenant setado retorna 0 linhas; teste cross-tenant continua passando |
| RNF-15 | Traces no Grafana, dashboard de taxa/erro/duração, Sentry com versão do release | Trace de uma reserva visível de ponta a ponta; alerta dispara com 5xx acima de 1% em 5 min |
| RNF-16 | Refresh token rotativo com detecção de reuso | Reusar um refresh token antigo revoga todos os tokens daquela sessão |
| RNF-17 | Alerta de orçamento no billing do GCP em US$ 10/mês | Alerta configurado e documentado no README |
| RNF-30 | Jobs rodam mesmo com o Cloud Run em zero instâncias: o Cloud Scheduler chama um endpoint autenticado a cada 5 min, que esvazia a fila dentro da própria requisição | Com zero instâncias, um lembrete vencido sai em até 5 min |
| RNF-31 | O worker usa um papel de banco próprio, com acesso entre tenants só à fila e à outbox_events, e define app.tenant_id antes de processar cada evento | Com RLS ligado, o worker processa eventos de dois tenants; sem app.tenant_id, o mesmo papel não lê nenhuma reserva |
| RNF-32 | O aceite de uma vaga da lista de espera confere expires_at na própria transação, sem depender do job de expiração | Aceite aos 31 min, antes de o job rodar, é recusado com 422 OFFER_EXPIRED; o próximo da fila recebe a oferta em até 35 min |

## Definition of Done

- URL pública com Swagger acessível
- Runbook em docs/runbook.md: deploy, rollback, rotação de segredos
- ADR 0004-row-level-security.md
- PR com descrição, mergeado na main
