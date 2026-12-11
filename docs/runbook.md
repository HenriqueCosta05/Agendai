---
description: Runbook da produção do Agendaí no Cloud Run, com o primeiro deploy passo a passo, o rollback em um comando, a rotação de segredos e o que conferir.
---

# Runbook de produção

Este runbook leva o Agendaí até uma URL pública no Cloud Run e o mantém lá. Nada aqui foi executado contra um projeto real: os scripts em `infra/` passaram por `shellcheck`, `actionlint` e pela conferência das flags com `gcloud --help`, e o primeiro uso é a primeira prova.

## Antes de começar

- Um projeto no Google Cloud com billing ativo, e o `gcloud` autenticado como dono.
- Um Postgres 17 gerenciado. Use o Neon ou o Cloud SQL, na mesma região do Cloud Run.
- `psql` na sua máquina.
- Um servidor SMTP de captura, que recebe e não entrega, como o sandbox do Mailtrap.
- Opcional: contas no Grafana Cloud e no Sentry.

**Não ligue um provedor de pagamento real.** O webhook usa um único segredo, `agendai-webhook-secret`, para todos os tenants, e o tenant vem do corpo assinado. Quem tiver o segredo marca como paga ou falha a reserva de qualquer tenant. Isso precisa mudar antes: veja [o segredo do webhook](api.md#the-one-secret-covers-every-tenant).

**Não ligue um SMTP que entregue de verdade.** O cadastro é aberto e não verifica o e-mail, então qualquer pessoa pode criar um cliente com o endereço de um terceiro e agendar para ele. Os tetos de envio limitam o volume, não o destinatário. Troque o SMTP de captura só depois que houver verificação de e-mail.

## Custo esperado

O orçamento do projeto é US$ 10 por mês. Confira os preços atuais antes de criar os recursos.

| Item | Cobrança | Observação |
| --- | --- | --- |
| Cloud Run | Por uso | `min-instances 0` e `max-instances 1`. A drenagem a cada 5 minutos soma cerca de 8.600 requisições curtas por mês. |
| Cloud Scheduler | Por job | Um job. |
| Neon | Plano gratuito | A drenagem acorda o banco a cada 5 minutos, o mesmo prazo em que ele adormece. Ele pode ficar ligado o mês inteiro e passar das horas de computação do plano. Acompanhe o consumo na primeira semana. |
| Cloud SQL | Por hora ligada | A menor instância fica ligada o tempo todo e sozinha pode consumir o orçamento. |
| Grafana Cloud e Sentry | Planos gratuitos | Bastam para um projeto deste tamanho. |

O alerta de orçamento só avisa por e-mail. Ele não interrompe gastos.

## Primeiro deploy

A ordem importa: os logins do banco dependem dos papéis que a primeira migration cria.

1. Crie os recursos do Google Cloud. O script cria contas de serviço, o repositório de imagens, os segredos vazios e a Workload Identity Federation, que só aceita um push na `main` deste repositório. O repositório é identificado pelo número, que não muda nem passa a outro dono, diferente do nome. Nenhuma chave JSON é gerada.

```bash
GITHUB_REPOSITORY_ID="$(gh api repos/<dono>/<repo> --jq .id)"
GCP_PROJECT_ID=<projeto> GITHUB_REPOSITORY_ID="$GITHUB_REPOSITORY_ID" infra/gcp/setup.sh
```

2. Crie o banco e aplique as migrations como dono, da sua máquina. Use o endereço direto, sem pooler, com `sslmode=require`.

```bash
read -rs MIGRATION_DATABASE_URL && export MIGRATION_DATABASE_URL
npm ci && npm run db:migrate
```

3. Crie os dois logins da aplicação. Crie-os por SQL, nunca pelo console do Neon: papéis criados pelo console recebem `BYPASSRLS`, o que anula o isolamento, e a API se recusa a subir com eles.

```bash
psql "$MIGRATION_DATABASE_URL" -f infra/gcp/logins.sql
```

4. Grave o valor de cada segredo. O comando lê o valor sem mostrá-lo e sem deixá-lo no histórico.

```bash
add() { printf 'valor de %s: ' "$1" >&2; read -rs v; printf %s "$v" | gcloud secrets versions add "$1" --data-file=-; echo; }
add agendai-migration-database-url   # a URL do dono, usada só pelo job de migration
add agendai-database-url             # a URL com agendai_api_login
add agendai-worker-database-url      # a URL com agendai_worker_login
add agendai-jwt-secret               # openssl rand -base64 32
add agendai-webhook-secret           # openssl rand -hex 32
add agendai-smtp-url                 # o SMTP de captura, como smtps://usuario:senha@host:porta
```

5. No GitHub, em Settings, Secrets and variables, Actions, aba Variables, crie as variáveis de repositório que o `setup.sh` imprimiu: `GCP_PROJECT_ID`, `GCP_REGION` e `GCP_WORKLOAD_IDENTITY_PROVIDER`. Enquanto `GCP_PROJECT_ID` não existir, o job de deploy fica pulado e a CI continua verde.

6. Em Settings, Environments, `production`, limite o ambiente à branch `main`.

7. Faça o merge na `main`, ou rode de novo a última execução da CI na `main`.

8. Copie a URL do serviço para a variável `PUBLIC_URL`, rode a CI de novo e crie o job do Scheduler. Sem `PUBLIC_URL` a rota de drenagem responde 404 e nenhum lembrete sai.

```bash
GCP_PROJECT_ID=<projeto> PUBLIC_URL=<url> infra/gcp/scheduler.sh
```

9. Crie o alerta de orçamento. O valor precisa estar na moeda da conta de billing: para uma conta em reais, passe `BUDGET_AMOUNT=<valor>BRL`.

```bash
GCP_PROJECT_ID=<projeto> GCP_BILLING_ACCOUNT=<id> infra/gcp/budget.sh
```

## Deploy de rotina

Todo push na `main` com a CI verde publica uma revisão nova. O `infra/gcp/deploy.sh` constrói a imagem, roda o job de migration e só então move o tráfego. Uma migration que falha interrompe o deploy com a revisão anterior ainda servindo.

**Toda migration precisa funcionar com a revisão anterior.** Ela roda antes do deploy, e o rollback não a desfaz. Adicione colunas e tabelas num deploy, passe a usá-las, e remova ou renomeie só num deploy posterior. Uma migration que altera dados de tabelas com RLS precisa de `NO FORCE` e `FORCE` em volta, como descreve o [ADR 0004](adr/0004-row-level-security.md).

### Ordem de entrada do RLS

O código que define o tenant e a migration que liga o RLS estão em commits separados: "the API and the worker connect as restricted roles" e "row level security by tenant". Num ambiente vazio os dois entram juntos, porque não há revisão anterior. Num ambiente que já roda o código anterior à Sprint 4, publique o primeiro commit, confirme que ele serve com os logins novos e só então publique o segundo. Um merge único leva os dois no mesmo deploy, e o rollback para o código anterior deixa de funcionar.

## Rollback

Um comando devolve o tráfego à revisão anterior à que está servindo:

```bash
GCP_PROJECT_ID=<projeto> infra/gcp/rollback.sh
```

Para escolher a revisão, liste com `gcloud run revisions list --service agendai-api --region <região>` e passe o nome como argumento. O rollback volta o código e a configuração daquela revisão, não o banco. O próximo deploy devolve o tráfego à revisão mais nova.

## Rotação de segredos

Grave a versão nova com a função `add` do passo 4 e crie uma revisão para que ela seja lida:

```bash
gcloud run services update agendai-api --region <região> --update-env-vars ROTATED_AT="$(date +%s)"
```

| Segredo | Como trocar | Efeito |
| --- | --- | --- |
| Senha de um login do banco | `\password <login>` no `psql`, depois a URL nova no segredo | Entre os dois passos, conexões novas falham. Faça em seguida. |
| `agendai-jwt-secret` | Versão nova e revisão | Os access tokens em uso passam a responder 401 até o cliente renovar. Os refresh tokens continuam válidos. |
| `agendai-webhook-secret` | Versão nova, revisão e o mesmo valor no provedor | Só um segredo vale por vez. Eventos assinados com o antigo recebem 401 e precisam ser reenviados. |
| `agendai-smtp-url` | Versão nova e revisão | Envios que falharem voltam a ser tentados. |
| `agendai-migration-database-url` | Versão nova | Vale no próximo deploy. |

Depois de confirmar, desative a versão antiga com `gcloud secrets versions disable`. Se um segredo vazou, troque-o antes de qualquer investigação.

## Traces, dashboard, alerta e Sentry

1. No Grafana Cloud, copie o endpoint OTLP e gere um token. Grave o cabeçalho em `agendai-otlp-headers`, no formato `Authorization=Basic%20<base64>`, e crie a variável `OTEL_EXPORTER_OTLP_ENDPOINT` no GitHub.
2. No Sentry, crie um projeto Node, grave o DSN em `agendai-sentry-dsn` e crie a variável `SENTRY_ENABLED` com o valor `true`.
3. Rode a CI de novo.
4. Importe `infra/grafana/dashboard.json` e carregue `infra/grafana/alerts.yml` com o `mimirtool rules load`. Confira antes o nome da métrica no Explore: as regras esperam `http_server_request_duration_seconds` com `job="agendai-api"`.
5. Ligue o alerta a um contato que avise você.

## O que conferir depois do deploy

| Verificação | Como | Requisito |
| --- | --- | --- |
| Swagger público | Abra `<url>/docs` | Definition of Done |
| Sem downtime | Rode `k6 run -e BASE_URL=<url> infra/k6/deploy-smoke.js` e publique uma revisão enquanto ele roda. Zero 5xx. | RNF-11 |
| IP real no rate limit | Envie 21 vezes `POST /auth/token` com um `X-Forwarded-For` diferente em cada uma. A 21ª deve responder 429. Se não responder, `TRUST_PROXY_HOPS` está errado. | RNF-13 |
| Lembrete com zero instâncias | Agende para daqui a 2h05, espere o serviço escalar a zero e confira o e-mail no SMTP de captura em até 5 minutos após o horário do lembrete. | RNF-30 |
| Trace ponta a ponta | No Grafana, abra o trace de `POST /bookings` e veja `outbox.process` e `notification.send` nele. | RNF-15 |
| Alerta de 5xx | Pare o banco por alguns minutos num ambiente de teste e veja o alerta disparar. | RNF-15 |
| Erro no Sentry | Confirme que o evento traz o release igual ao commit. | RNF-15 |

## Falhas conhecidas

- **E-mails parados.** O log `The global limit of N notifications a day is used up` indica o teto. Um único tenant, ou vários criados para isso, consegue esgotá-lo e atrasar os lembretes dos outros até eles perderem o prazo.
- **Eventos com falha.** Ficam com `status = 'failed'` em `outbox_events` e geram um erro no Sentry. Reenvie como em [Operations](operations.md#the-outbox-worker), definindo antes `app.tenant_id` na transação.
- **`/ready` com 503.** O banco não respondeu em 3 segundos. O `/health` continua 200, e o Cloud Run não reinicia o contêiner.
- **Backup.** `pg_dump` com o dono falha nas tabelas com RLS. Use os snapshots ou o point-in-time recovery do provedor.
