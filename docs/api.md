---
description: How to call the Agendai HTTP API, with examples for sign-up, creating a unit and listing records, and the meaning of each error status.
---

# API

The API speaks JSON over HTTP. Request bodies are validated with Zod, and an invalid body returns `400`. Every route except the authentication endpoints and `GET /metrics` needs an access token in the `Authorization` header. The full list of routes, with access rules and body schemas, is in the [generated endpoint reference](generated/endpoints.md).

## Conventions

- Identifiers are UUIDs. A malformed identifier in the path returns `400 Bad Request`.
- Unit, service and professional lists return every row of the caller's tenant, sorted by name. The API has no pagination yet.
- Each resource follows the same pattern: `GET` a list, `GET` one record, `POST` to create, `PATCH` to change, and `DELETE` to remove. `PATCH` requires at least one field.
- A record that belongs to another tenant looks the same as one that does not exist. Both return `404 Not Found`.

## Errors

Every error is an `application/problem+json` body (RFC 9457). `code` is stable, so match on `code` rather than on `detail`. Validation failures also list each issue in `errors`.

```json
{
  "type": "urn:agendai:problem:slot-taken",
  "title": "Conflict",
  "status": 409,
  "code": "SLOT_TAKEN",
  "detail": "The professional already has a booking at that time"
}
```

| Status and codes | When it happens |
| --- | --- |
| `400`: `VALIDATION_FAILED`, `BAD_REQUEST`, `CLIENT_ID_REQUIRED`, `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_INVALID` | The request is malformed or incomplete. |
| `401`: `MISSING_CREDENTIALS`, `UNAUTHORIZED` | The access token is missing, or it is expired or not accepted. |
| `403`: `FORBIDDEN`, `CLIENT_SUSPENDED` | The role does not allow the action, or the client is blocked from booking. |
| `404`: `NOT_FOUND` | The record does not exist, or the caller may not see it. |
| `409`: `SLOT_TAKEN`, `BOOKING_NOT_RESCHEDULABLE`, `BOOKING_NOT_CANCELLABLE`, `BOOKING_NOT_MARKABLE`, `CLASS_FULL`, `ALREADY_ENROLLED`, `ALREADY_IN_WAITLIST`, `NO_ACTIVE_OFFER`, `IDEMPOTENCY_KEY_IN_USE`, `CONFLICT` | The request clashes with the current state. |
| `422`: `OUTSIDE_SCHEDULE`, `OUTSIDE_BOOKING_WINDOW`, `ATTENDANCE_TOO_EARLY`, `CLASS_NOT_FULL`, `CLASS_ALREADY_STARTED`, `OFFER_EXPIRED`, `IDEMPOTENCY_MISMATCH` | The request is well formed and cannot be carried out. |
| `429`: `TOO_MANY_REQUESTS` | The rate limit was reached. Wait the seconds in `Retry-After`. |

Every response carries `x-request-id`. Send your own (up to 128 letters, digits, `.`, `_`, `:` or `-`) to follow a request through the logs and traces. The interactive description of the API is at `/docs`, which production serves only with `API_DOCS=true`.

Each IP may send 300 requests a minute to each route, and 20 a minute to each route under `/auth`. The counts are kept in memory, so every instance of the API allows the whole limit on its own.

## Moving a client to the new contract

Two changes break clients written for the earlier API.

Errors changed shape. Read the fields this way:

| Earlier field | Read now |
| --- | --- |
| `statusCode` | `status` |
| `error` | `title` |
| `message` as text | `detail` |
| `message` as a list | `errors` |
| None | `code`, the stable value to branch on |

Accept the `application/problem+json` content type wherever the client checks for `application/json` before parsing an error.

Availability times changed from UTC (`2027-03-29T08:00:00.000Z`) to the unit's offset (`2027-03-29T09:00:00+01:00`). Both name the same instant:

- Parse them with an ISO 8601 parser and compare instants, not strings.
- Do not cut the text or append `Z`. The clock time in the value is already the unit's local time, so converting it again shifts it.
- Send a value back unchanged as `startsAt` to book it.
- Expect fewer slots: times less than 1 hour or more than 60 days ahead are no longer listed.

## First requests

Set the base URL once, and replace the placeholder values with your own:

```bash
export API=http://localhost:3000
```

Sign up. This creates a tenant and its first admin, and returns the tokens:

```bash
curl -s "$API/auth/sign-up" \
  -H 'content-type: application/json' \
  -d '{"tenantName":"Clinic One","name":"Ada Lovelace","email":"ada@example.com","password":"use-a-long-passphrase"}'
```

Copy `accessToken` from the response into a variable:

```bash
export ACCESS_TOKEN=<accessToken from the response>
```

Create a unit:

```bash
curl -s "$API/units" \
  -H "authorization: Bearer $ACCESS_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"name":"Downtown","timezone":"America/Sao_Paulo"}'
```

List the units of the tenant:

```bash
curl -s "$API/units" -H "authorization: Bearer $ACCESS_TOKEN"
```

## Request bodies

| Endpoint | Body |
| --- | --- |
| `POST /units` | `name` (2 to 120 characters) and `timezone` (an IANA name, such as `America/Sao_Paulo`). |
| `POST /services` | `name` (2 to 120 characters), `durationMin` (5 to 1440), `bufferMin` (0 to 240, default 0) and `capacity` (1 to 500, default 1). A capacity of 1 means an individual service. |
| `POST /professionals` | `userId`, the id of a user with the `professional` role in the same tenant, and `unitId`, the id of a unit in the same tenant. |
| `POST /members` | `name`, `email`, `password` (12 to 128 characters) and `role` (`admin`, `professional` or `client`). |

`PATCH` on units and services accepts the same fields, all optional. `PATCH` on professionals takes only `unitId`, which is required.

## Availability

`GET /units/:id/availability?from=YYYY-MM-DD&to=YYYY-MM-DD` returns the free slots of each individual service (capacity 1) in the unit. Add `serviceId` to ask for one service. Both dates are local to the unit's timezone and included. The range can cover at most 31 days.

```bash
curl -s "$API/units/$UNIT_ID/availability?from=2027-03-29&to=2027-03-29" -H "authorization: Bearer $ACCESS_TOKEN"
```

Each service lists its slots, one per professional and start time, in ISO 8601 with the unit's offset. `endsAt` is the end of the service, and the buffer after it is not included.

```json
[
  {
    "serviceId": "...",
    "serviceName": "Haircut",
    "durationMin": 50,
    "bufferMin": 10,
    "slots": [{ "professionalId": "...", "startsAt": "2027-03-29T09:00:00+01:00", "endsAt": "2027-03-29T09:50:00+01:00" }]
  }
]
```

The rules:

- A professional's weekly schedule gives the working windows, read in the unit's timezone.
- Slots follow each other every `durationMin + bufferMin` minutes, starting at the beginning of each window. A 09:00 to 12:00 window with a 50 minute service and a 10 minute buffer gives 09:00, 10:00 and 11:00.
- A slot is offered only when its service and buffer both fit inside the window.
- A slot is blocked when it overlaps the professional's time off, a class, or a booking that is `pending` or `confirmed`.
- Slots of one professional never block another professional.
- Only times from 1 hour to 60 days ahead are listed.
- When the unit moves its clocks, a repeated local time means its first occurrence, and a skipped one moves forward by the same amount.
- Dates and instants outside the years 1900 to 2999 return `400 VALIDATION_FAILED`.

## Schedules and time off

All paths start with `/professionals/:id`.

| Endpoint | What it does |
| --- | --- |
| `GET /schedule` | Reads the weekly windows, for an `admin` or the professional themself. |
| `PUT /schedule` | Replaces the whole week, for an `admin`. |
| `GET /time-off?from=&limit=&offset=` | Lists time off that ends after `from` (now by default), for an `admin` or the professional. |
| `POST /time-off` | Blocks a period of at most 366 days, for an `admin`. |
| `DELETE /time-off/:timeOffId` | Removes a period, for an `admin`. |

- A window is `{ "weekday": 1, "startTime": "09:00", "endTime": "12:00" }`, in the unit's local time. Weekday 0 is Sunday.
- Windows of one weekday cannot overlap, and a week holds at most 50.
- `startsAt` and `endsAt` of time off are instants with an offset.
- Neither change cancels what is already booked. `POST /time-off` answers with `overlappingBookingIds` and `overlappingClassSessionIds`, for the admin to move or cancel.

## Bookings

| Endpoint | What it does |
| --- | --- |
| `POST /bookings` | Creates a confirmed booking, for a `client` or an `admin`. A client books for themself, and an admin sends `clientId`. |
| `PATCH /bookings/:id/reschedule` | Moves an upcoming booking to another time of the same professional, for a `client` or an `admin`. |
| `GET /bookings?from=&to=&limit=&offset=` | Lists bookings that overlap the period (instants with offset, at most 31 days), for any role. |
| `GET /bookings/:id` | Reads one booking, for any role. |
| `POST /bookings/:id/cancel` | Cancels an upcoming booking, for the client who holds it or an `admin`. |
| `PATCH /bookings/:id/attendance` | Records `completed` or `no_show`, for the professional of the booking. |

An admin sees every booking of the tenant, a client only their own, and a professional only their own agenda.

The list comes ordered by start, `limit` at a time (50 by default, 100 at most), skipping `offset` (up to 10000). A page shorter than `limit` is the last. A booking made or moved between two requests can shift an item from one page to another.

```bash
curl -s "$API/bookings" \
  -H "authorization: Bearer $ACCESS_TOKEN" \
  -H "idempotency-key: $(uuidgen)" \
  -H 'content-type: application/json' \
  -d '{"professionalId":"...","serviceId":"...","clientId":"...","startsAt":"2027-03-29T09:00:00+01:00"}'
```

The booking rules:

- `startsAt` needs an offset or `Z`, and must be a start that availability offers for that service. Other times return `422 OUTSIDE_SCHEDULE`.
- The start must be from 1 hour to 60 days ahead, or the answer is `422 OUTSIDE_BOOKING_WINDOW`.
- Two requests for the same time cannot both succeed. The loser receives `409 SLOT_TAKEN`.
- `Idempotency-Key` is a UUID that identifies one attempt. Retrying with the same key and body returns the first outcome for 24 hours, including a `409`. Use a new key to try again.
- The same key with another body returns `422 IDEMPOTENCY_MISMATCH`.
- A rescheduled booking keeps its length. A past or inactive booking returns `409 BOOKING_NOT_RESCHEDULABLE`.
- A client can reschedule only while the current start is 12 hours or more away, the same limit as free cancellation, and receives the same code after that. An admin has no such limit, and the new time must still be inside the booking window.
- A seat in a class cannot be rescheduled by anyone: cancel it and book another class.

## Cancellation, attendance and the block

- A client who cancels 12 hours or more before the start pays nothing. Later, the booking becomes `late_cancel` and counts as an absence. A cancellation by an admin never counts.
- Cancelling a booking that is already cancelled returns it unchanged, so a retry is safe.
- A booking that started cannot be cancelled: `409 BOOKING_NOT_CANCELLABLE`.
- The professional of the booking records attendance from the start on. Earlier it is `422 ATTENDANCE_TOO_EARLY`, another professional receives `403`, and the record can be corrected later.
- `late_cancel` and `no_show` are absences. Three in 30 days block the client for 7 days from the moment the third is recorded. A new booking, a class seat, joining a waitlist and accepting an offer then answer `403 CLIENT_SUSPENDED`, with `suspendedUntil`. Rescheduling still works.

## Classes and waitlists

A class is a session of a service whose capacity is above 1. It occupies the professional like a booking does.

| Endpoint | What it does |
| --- | --- |
| `POST /class-sessions` | Schedules a class from `professionalId`, `serviceId` and `startsAt`. Admins only. The capacity comes from the service. |
| `GET /class-sessions?from=&to=&limit=&offset=` | Lists classes with `seatsAvailable`, for any role. |
| `POST /class-sessions/:id/bookings` | Books a seat. Needs `Idempotency-Key`. A client books for themself, and an admin sends `clientId`. |
| `POST /class-sessions/:id/waitlist` | Joins the waitlist of a full class and returns the `position`. |
| `POST /class-sessions/:id/waitlist/accept` | Takes the seat offered to the caller. Needs `Idempotency-Key`. Clients only. |

- A seat is a booking: it is listed, cancelled and reminded like any other, and it cannot be rescheduled.
- When a seat opens, it is held for the first client in line for 30 minutes, or until the class starts. The client is told by e-mail. A held seat counts as taken.
- After the offer ends, the seat goes to the next in line. Accepting late returns `422 OFFER_EXPIRED`.
- A blocked client is passed over and keeps the place in line.
- No endpoint cancels a whole class or leaves a waitlist yet.

## Reminders

A booking is reminded by e-mail 24 hours and 2 hours before it starts. A reschedule moves both, and a cancellation removes them. A reminder whose moment already passed when the booking was made is not sent. Delivery is at least once: see [ADR 0003](adr/0003-transactional-outbox.md).

## Metrics

`GET /metrics` returns the Prometheus text format to a caller with `METRICS_TOKEN`. See [Observability](observability.md) for what it reports.

## Occupancy report

`GET /metrics/occupancy?from=2027-04-05&to=2027-04-30` is for admins. `unitId` limits it to one unit, and the range covers at most 31 local dates. Each unit comes with:

- `availableMinutes`: the weekly schedule of its professionals, minus time off.
- `occupiedMinutes`: individual bookings that are confirmed, completed or no-show, and classes, counted inside the available time only.
- `occupancyRate`: occupied divided by available.
- `noShowRate`: `no_show` and `late_cancel` divided by those two plus `completed`. A booking whose attendance nobody recorded is left out.

A professional who changed units takes their past bookings along.

## Payment webhook

The payment provider is simulated. It calls `POST /webhooks/payments` with a JSON body and two headers:

| Header | Value |
| --- | --- |
| `X-Webhook-Timestamp` | Unix time in seconds, at most 5 minutes from the API's clock. |
| `X-Webhook-Signature` | `sha256=` and the hex HMAC-SHA256 of `<timestamp>.<body>`, with `WEBHOOK_HMAC_SECRET`. |

```bash
body='{"id":"evt_1","type":"payment.succeeded","tenantId":"<tenant>","bookingId":"<booking>","amountCents":15000}'
ts=$(date +%s)
sig=$(printf '%s.%s' "$ts" "$body" | openssl dgst -sha256 -hmac "$WEBHOOK_HMAC_SECRET" -r | cut -d' ' -f1)
curl -X POST http://localhost:3000/webhooks/payments -H 'Content-Type: application/json' \
  -H "X-Webhook-Timestamp: $ts" -H "X-Webhook-Signature: sha256=$sig" --data "$body"
```

`type` is `payment.succeeded` or `payment.failed`, and sets the booking's `paymentStatus` to `paid` or `failed`. A paid booking stays paid. Nothing else about the booking changes. The same `id` a second time answers `{"duplicate": true}`. A wrong signature or a stale timestamp answers 401.

### The one secret covers every tenant

**This must change before a real provider is connected.** `WEBHOOK_HMAC_SECRET` is a single secret for the whole API, and the tenant comes from the signed body. Whoever holds the secret can mark a booking of any tenant as paid or failed, given the tenant and booking ids. One leak, from the provider or from here, exposes every clinic at once.

A real provider needs a secret per tenant or per provider account. The API must choose the secret from something the sender cannot pick freely, such as a path per account, and take the tenant from that choice instead of the body. It also needs to accept two secrets during a rotation, and to check the amount against what the booking costs, which the API does not store today.

## Health

`GET /health` answers 200 while the process runs. `GET /ready` answers 200 while the database answers, and `503 DATABASE_UNAVAILABLE` otherwise.

## Rate limits

Two limits apply, both with `429` and `Retry-After`: per IP and route (`RATE_LIMIT_PER_MINUTE`, and `AUTH_RATE_LIMIT_PER_MINUTE` under `/auth`), and per tenant for authenticated requests (`TENANT_RATE_LIMIT_PER_MINUTE`).
