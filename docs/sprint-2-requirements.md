---
description: Requisitos da Sprint 2 do Agendaí, com o critério de aceite de cada um e a Definition of Done, copiados do documento do projeto.
---

# Sprint 2: requisitos

Cópia da seção "Sprint 2" do documento de requisitos do projeto, feita em 2026-12-10. Se o documento original mudar, atualize esta página.

A Sprint 2 fecha quando os 13 requisitos abaixo passam no CI. Aulas em grupo, lembretes e política de faltas ficam para a Sprint 3.

| ID | Requisito | Critério de aceite |
| --- | --- | --- |
| RF-01 | GET /units/:id/availability retorna horários livres por serviço, considerando grade semanal, time_off, duração + buffer e reservas confirmadas | Grade 9h–12h, serviço de 50 min + 10 min de buffer: retorna 9h00, 10h00 e 11h00 |
| RF-02 | Datas em ISO 8601 com offset; grade interpretada no fuso da unidade | Unidades de São Paulo e Lisboa retornam horários corretos, inclusive no dia da troca de horário de verão em Lisboa |
| RF-03 | POST /bookings aceita só horários dentro da grade e fora de bloqueios | Horário fora da grade ou em férias: 422 OUTSIDE_SCHEDULE |
| RF-04 | Conflito garantido por exclusion constraint em (professional_id, period) para reservas confirmadas | 50 requisições simultâneas no mesmo horário: 1 resposta 201 e 49 respostas 409 SLOT_TAKEN |
| RF-05 | Idempotency-Key (UUID) obrigatório, válido por 24h | Mesma chave e corpo 3 vezes: 1 reserva e a mesma resposta. Mesma chave com corpo diferente: 422 IDEMPOTENCY_MISMATCH |
| RF-06 | PATCH /bookings/:id/reschedule em uma única transação, com a mesma checagem de conflito | Remarcar para horário ocupado: 409 e a reserva original continua intacta |
| RF-07 | Permissões: cliente reserva só para si, admin reserva para qualquer cliente do tenant, profissional vê só a própria agenda | Cliente reservando em nome de outro: 403 |
| RF-08 | Janela de reserva: mínimo de 1h e máximo de 60 dias de antecedência | Fora da janela: 422 OUTSIDE_BOOKING_WINDOW |
| RNF-01 | GET /availability rápido com volume, usando índice GiST em period | Medição local com 10 mil reservas: p95 < 200 ms (a medição oficial fica para a Sprint 5) |
| RNF-02 | Erros no formato application/problem+json (RFC 9457) com code estável | Todos os 4xx desta sprint retornam type, title, status e code |
| RNF-03 | Spans OpenTelemetry no cálculo de disponibilidade e na criação de reserva; conflitos logados com tenant_id | Um 409 aparece no trace e no log com o mesmo request_id |
| RNF-04 | Isolamento de tenant em todas as queries novas | Teste cross-tenant em cada endpoint novo retorna 404 |
| RNF-05 | Extensão btree_gist e a constraint criadas por migration SQL versionada | Migration roda limpa no CI, num banco vazio |

Comece calculando os horários na hora da consulta (generate_series sobre a grade, menos as reservas). Só materialize os slots numa tabela se o RNF-01 falhar.

## Definition of Done

- Testes de integração com Postgres real cobrindo RF-01 a RNF-05, verdes no CI
- OpenAPI atualizado com exemplos de sucesso e de cada erro
- ADR 0001-exclusion-constraint.md: por que constraint em vez de SELECT ... FOR UPDATE
- PR com descrição, mergeado na main
