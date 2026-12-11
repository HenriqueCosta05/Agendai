---
description: Requisitos da Sprint 3 do Agendaí, com o critério de aceite de cada um e a Definition of Done, copiados do documento do projeto.
---

# Sprint 3: requisitos

Cópia da seção "Sprint 3" do documento de requisitos do projeto, feita em 2026-12-11. Se o documento original mudar, atualize esta página.

A Sprint 3 fecha quando os 11 requisitos abaixo passam no CI. Ela traz as aulas em grupo que ficaram de fora da Sprint 2 e todo o processamento assíncrono.

| ID | Requisito | Critério de aceite |
| --- | --- | --- |
| RF-09 | Reserva em aula em grupo respeita a capacidade sob concorrência (lock na linha da sessão ou contador com CHECK) | Capacidade 10 e 30 requisições simultâneas: 10 respostas 201 e 20 respostas 409 CLASS_FULL |
| RF-10 | POST /class-sessions/:id/waitlist só aceita entrada em aula cheia e retorna a posição | Entrar duas vezes na mesma fila: 409. Aula com vaga: 422 CLASS_NOT_FULL |
| RF-11 | Cancelamento em aula cheia oferece a vaga ao primeiro da fila por 30 minutos; sem aceite, a oferta passa ao próximo | Com relógio controlado: oferta expira aos 30 min e o segundo da fila recebe a vaga |
| RF-12 | Lembretes 24h e 2h antes, agendados na criação, reagendados na remarcação e cancelados no cancelamento | Nenhum lembrete sai para reserva cancelada; reserva remarcada recebe só os lembretes do novo horário |
| RF-13 | Cancelamento até 12h antes é grátis; depois disso a reserva vira late_cancel e conta como falta | Cancelar 11h59 antes registra falta; 12h01 antes, não |
| RF-14 | PATCH /bookings/:id/attendance marca presença ou falta, só pelo profissional da reserva e só depois do início | Outro profissional: 403. Antes do início: 422 |
| RF-15 | Três faltas em 30 dias bloqueiam novas reservas por 7 dias | Cliente bloqueado recebe 403 CLIENT_SUSPENDED com a data de fim do bloqueio |
| RNF-06 | Outbox: evento gravado na mesma transação da reserva; worker com retry exponencial (máx. 5 tentativas) e dead-letter | Matar o worker no meio do envio: o evento é reenviado sem duplicar, porque o consumidor deduplica por event_id |
| RNF-07 | Relógio injetável (Clock) em toda regra que depende de tempo | Nenhum teste usa sleep ou depende da hora real |
| RNF-08 | Notificações atrás de uma interface: e-mail real (Mailpit no local) e WhatsApp como adapter mock | Trocar o adapter não exige mudança no domínio |
| RNF-09 | Métricas da fila: jobs pendentes, falhos e latência de processamento | As três métricas aparecem no endpoint de métricas e no trace do job |

## Definition of Done

- Testes de integração cobrindo RF-09 a RNF-09, verdes no CI
- ADR 0002-pg-boss-over-redis.md e ADR 0003-transactional-outbox.md
- OpenAPI atualizado com os novos endpoints e erros
- PR com descrição, mergeado na main
