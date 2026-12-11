---
description: Plano da Sprint 3, com a ordem das entregas, o desenho de concorrência e as decisões tomadas onde o documento não define o comportamento.
---

# Sprint 3: plano e decisões

Plano escrito antes do código e conferido no fim da sprint. Os [requisitos](sprint-3-requirements.md) mandam; esta página registra como eles são atendidos e o que foi decidido onde eles não falam nada.

## Ordem das entregas

1. Clock: relógio controlável nos testes e regra de lint que proíbe ler a hora fora de `Clock`.
2. Outbox, worker pg-boss, canais de notificação e lembretes.
3. Cancelamento, presença e suspensão.
4. Aulas em grupo e lista de espera.
5. Métricas da fila, ADRs 0002 e 0003 e documentação.

## Desenho de concorrência

- **Agenda do profissional.** A tabela `professional_occupancy`, mantida por triggers, tem uma exclusion constraint própria. Reservas individuais e aulas ocupam linhas nela, então não se sobrepõem. A vaga de aula não ocupa linha: quem ocupa é a aula.
- **Capacidade.** `class_sessions` guarda `seats_taken` e `seats_held`, mantidos por triggers, com `CHECK (seats_taken + seats_held <= capacity)`.
- **Fila.** Aceite, expiração e cancelamento travam a linha da aula (`FOR UPDATE`) antes de ler a fila. A vaga ofertada fica retida em `seats_held`.
- **Lembretes.** O worker trava a reserva (`FOR SHARE`) só para decidir, e envia sem lock. Um cancelamento já confirmado impede o envio. Um cancelamento que chega com o envio em curso não espera por ele, e aquele lembrete pode chegar logo depois (ver ADR 0003).
- **Justiça entre tenants.** O relay pega os eventos em turnos entre tenants, no máximo 20 de cada por passada, com a expiração de oferta na frente.

## Entrega pelo menos uma vez

A deduplicação por `event_id` fica em `outbox_events`: o consumidor confere `status = 'pending'` sob lock, reivindica o evento por 60 s (`claimed_until`), envia fora da transação e marca `processed`. Se o processo morrer depois de o servidor SMTP aceitar a mensagem e antes do commit, o e-mail sai de novo, com o mesmo `Message-ID`. Marcar antes de enviar trocaria a duplicidade por perda, e um lembrete repetido é o risco menor.

## Endpoints que o documento não define

O documento cita só `POST /class-sessions/:id/waitlist`. O mínimo para usar aulas é:

| Endpoint | Quem chama |
| --- | --- |
| `POST /class-sessions` | admin |
| `GET /class-sessions?from&to` | qualquer papel do tenant |
| `POST /class-sessions/:id/bookings` | cliente (para si) ou admin |
| `POST /class-sessions/:id/waitlist/accept` | só o cliente convidado |

## Decisões onde o documento não fala

| Ponto | Decisão |
| --- | --- |
| Cancelar exatamente 12h antes | Grátis ("até 12h antes") |
| Cancelamento feito pelo admin | Nunca conta falta |
| Janela de 30 dias | Faltas ocorridas há 30 dias ou menos, contadas quando a falta é registrada |
| Data da falta | Cancelamento tardio: o momento do cancelamento. Não comparecimento: o início da reserva |
| Início do bloqueio | 7 dias a partir do registro da terceira falta |
| Alcance do bloqueio | Reserva, vaga de aula, entrada na fila e aceite, mesmo feitos pelo admin. Remarcar continua permitido |
| Correção de presença | O profissional pode trocar presença por falta e o contrário; o bloqueio é calculado a partir das reservas |
| Lembrete cujo horário já passou na criação | Não é agendado |
| Oferta perto do início da aula | Vale até 30 minutos ou até o início, o que vier primeiro |
| Aceite com a aula a menos de 1h | Permitido: a janela de 1h vale para reserva nova, não para oferta |
| Cliente suspenso na fila | Não recebe oferta e continua na fila |
| Reserva sem `service_id` | Pode ser cancelada, com a mesma regra das 12h. Presença responde 409 |
| Remarcar uma vaga de aula | Não permitido: cancele e reserve outra |
| Cancelar o que já está cancelado | 200 com a reserva como está |
| Convidado que reserva em vez de aceitar | Consome a própria oferta |
| Capacidade da aula | Copiada do serviço, que precisa ter capacidade 2 ou mais |
| Limite de envio | 200 notificações por hora por tenant; o excedente espera 5 minutos |

## Risco aberto: remarcar para escapar da política de 12h

Um cliente remarca até 1h antes para uma data distante e depois cancela sem falta. A regra de remarcação não foi alterada. Proposta, a decidir pelo dono do projeto: continuar permitindo remarcar até 1h antes, mas, quando a remarcação ocorrer a menos de 12h do início, marcar a reserva para que qualquer cancelamento posterior conte como falta. A alternativa mais simples é exigir 12h de antecedência também para remarcar.

## Fora desta sprint

Cancelar ou remarcar uma aula inteira, sair da fila, e tudo das Sprints 4 a 6.
