# Booking API

The shared D1 binding is `DB`. Generate migrations with `npm run db:generate` before publishing. Every pending or confirmed request reserves one workshop slot using an atomic partial unique index. The default duration is one hour, open 24/7. Dates use Europe/Moscow, from today through today + 29 days.

## Availability

`GET /api/availability?date=2026-12-01`

Returns `{date, timezone, minDate, maxDate, slots: [{time: "00:00", available: true}, ...]}`. Past or reserved slots are false. Invalid dates return 400; unavailable database returns 503. No customer information is returned.

## Submit

`POST /api/bookings`, `Content-Type: application/json`.

Body: `{customerName, phone, email, service, date, time, comment?, consent: true, idempotencyKey}`. Email is mandatory. The idempotency key is 16–100 ASCII letters, digits, underscores or hyphens (a UUID works), and can alternatively be supplied in `Idempotency-Key`. Reuse it only to retry the exact same request; use a new key after editing the form or starting another booking.

Service IDs: `tire-change`, `tire-repair`, `balancing`, `wheel-straightening`, `storage`, `consultation`. Only full-hour slots from `00:00` through `23:00` are accepted. Customer name is 2–100 characters, comment max 1000, email max 254. Russian 8/10-digit phone formats normalize to +7; international numbers with 10–15 digits are accepted.

201 returns `{id, status: "confirmed", message: "Запись сохранена. Ждём вас в выбранное время.", emailStatus}` only after D1 saved the confirmed booking. It needs no staff confirmation call. A retry with the same key and request returns 200 and `repeated: true`; a cancelled booking returns 409 `BOOKING_CANCELLED` and cannot be silently reopened. A pre-existing manual pending request remains pending and does not receive an automatic confirmation email on retry. A taken slot returns 409 with `code: "SLOT_TAKEN"`; a reused key with different data returns 409. Invalid input returns 400, cross-origin browser requests 403, incorrect content type 415, excessive body 413, database failure 503. The schema default remains `pending` for manual entries; the public handler explicitly inserts `confirmed`. Applied migrations must not be rewritten.

## Email

Runtime secrets: `RESEND_API_KEY`, `MAIL_FROM` (a sender verified in Resend), optional `BOOKING_NOTIFICATION_EMAIL` (defaults to `rooo.rol@inbox.ru`). Never commit credentials. Without the first two values, the booking still saves and `emailStatus` is `not_configured`.

The customer email confirms the booking automatically and includes the service, date/time, address (Санкт-Петербург, Ленинский проспект, 141), phone (+7 (921) 363-20-25), and cancellation or rescheduling by phone. The business gets an automatic notification with customer contact details and service/time. Delivery state and attempts persist in `email_outbox`; atomic claims and provider idempotency keys guard concurrent retries. Retries of the identical confirmed POST retry failed or unconfigured delivery, but never resend sent items. There is no automatic outbox scheduler or public retry endpoint. `emailStatus` is `sent`, `partial`, `failed`, `not_configured`, or `pending`; only `sent` means both API send requests were accepted by the provider, not proof of inbox delivery. Missing email configuration or a mail failure never removes or unconfirms the saved booking.

`GET /api/bookings` returns 405 and never lists personal information. Do not test with live email credentials or real recipients.

## Staff API

Configure runtime secret `ADMIN_TOKEN` with a cryptographically random value. Every staff request requires `Authorization: Bearer <token>`; comparisons use SHA-256 digests and a constant-time byte comparison. Missing configuration returns 503; missing or invalid credentials return 401 before any database read.

`GET /api/admin/bookings` returns `{bookings: [{id, customerName, phone, email, service, date, time, comment, status, createdAt}], limit: 200}` ordered by date descending and time ascending. Optional query filters: `date=YYYY-MM-DD`, `status=pending|confirmed|cancelled`. The secret and idempotency keys are never returned.

`PATCH /api/admin/bookings/{id}` with JSON `{status: "pending"|"confirmed"|"cancelled"}` returns `{booking: {id, status}}`. Cancellation frees the slot through the partial unique index. Reopening a cancelled request when its slot has since been reserved returns 409 `SLOT_TAKEN`, atomically. Status updates for past dates are allowed. Unknown ID returns 404. Status updates do not send additional email. Keep staff keys in memory in the admin UI, never source code or public URLs.
