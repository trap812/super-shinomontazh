# Booking API

## Daily capacity and migrations

The shared D1 binding is `DB`. Booking is by day, with no exact time. The default daily limit is 8 active requests; staff may set a date-specific integer limit from 0 through 8. Both `pending` and `confirmed` count toward the limit; `cancelled` does not. Public dates use Europe/Moscow and run from today through today + 29 days.

Generate a NEW schema migration, preserving all applied migrations. It must add `bookings.car_brand` with constant default `''` for legacy records, drop `bookings_active_slot_unique`, and create `daily_limits` with its integer/range check. Append the exact triggers from `app/api/DAILY_CAPACITY.sql` to the new migration before applying it. Drizzle does not generate these triggers. Never change `0000` or any previously applied SQL.

The INSERT trigger enforces capacity within the same SQLite write operation, including concurrent requests. An existing idempotency key bypasses the count trigger so an identical replay remains successful on a full date; the unique key and request hash still prevent duplicates or altered retries. The UPDATE trigger enforces capacity when reactivating a cancelled request or changing its date. It excludes the row being updated. Changing an already active request between pending/confirmed on the same date remains allowed after staff lowers a limit below its existing count. Cancellation always frees capacity. Lowering the limit never deletes or cancels existing requests.

The legacy `time` column is retained unchanged for old records. New requests explicitly store `time: ''`. Old requests, including those with old times or empty legacy car brands, remain in the database and count toward daily capacity.

## Public availability

`GET /api/availability?date=2026-12-01`

Returns `{date, capacity, booked, remaining, available, busy, message, minDate, maxDate, timezone}`. `remaining = max(0, capacity - booked)`, `available = remaining > 0`, `busy = remaining === 0`. No time slots or customer information are returned. Invalid/out-of-range dates return 400; database failure returns 503. Availability is advisory; the database trigger makes the authoritative acceptance decision.

## Submit

`POST /api/bookings`, `Content-Type: application/json`.

Body: `{customerName, carBrand, phone, email, service, date, comment?, consent: true, idempotencyKey}`. There is no required time field; any legacy supplied time is ignored. Customer name is mandatory, 2–100 characters; car brand is mandatory, 2–80 characters. Email is mandatory, max 254 characters. Comment max 1000. Russian 8/10-digit phone formats normalize to +7; international numbers with 10–15 digits are accepted. Service IDs: `tire-change`, `tire-repair`, `balancing`, `wheel-straightening`, `storage`, `consultation`.

The idempotency key is 16–100 ASCII letters, digits, underscores or hyphens (a UUID works), alternatively supplied in `Idempotency-Key`. Reuse it to retry the exact same request. Editing the form or creating another request needs a new key.

201 returns `{id, status: "pending", message, emailStatus}` only after D1 saves the request. The message says the staff member will call soon to agree the visit. No exact arrival time is promised. An identical active replay returns 200 and `repeated: true`, without creating a second record or sending mail. It returns the actual current status and read-only outbox delivery status, with no customer details; staff edits are never overwritten. An altered replay returns 409. A cancelled replay returns 409 `BOOKING_CANCELLED` and cannot silently reopen a request.

When capacity is reached, returns 409 `{error, code: "DAY_FULL", ...daySummary}`; the message says all online-booking places are occupied and suggests another date or calling. Capacity 0 instead says online booking is closed for the day. Invalid input returns 400, cross-origin browser requests 403, incorrect content type 415, excessive body 413, database failure 503. `GET /api/bookings` returns 405 and never lists personal details.

## Email

Runtime secrets: `RESEND_API_KEY`, `MAIL_FROM` (a sender verified in Resend), optional `BOOKING_NOTIFICATION_EMAIL` (defaults to `rooo.rol@inbox.ru`). Never commit credentials or test with live email credentials/real recipients. Without the first two values, the request still saves as pending and `emailStatus` is `not_configured`.

The customer acknowledgment contains the chosen day, service, car brand, address (Санкт-Петербург, Ленинский проспект, 141), phone (+7 (921) 363-20-25), and cancellation/change by phone. It says staff will call soon, and explicitly does not confirm an exact time. The business notification includes the car brand and callback contact details.

Delivery state and attempts persist in `email_outbox`; atomic claims and provider idempotency keys guard concurrent sends. Only the initial successful insert calls the notification workflow. Identical POST retries inspect delivery state without sending or retrying emails, so they cannot mail stale original contact details after staff edits. Missing outbox rows or in-progress delivery return `pending`. There is no automatic outbox scheduler or public retry endpoint. `emailStatus` is `sent`, `partial`, `failed`, `not_configured`, or `pending`; `sent` means both send requests were accepted by Resend API, not proof of inbox delivery. Email failure never removes the request.

## Staff API

Every staff request requires `Authorization: Bearer <ADMIN_TOKEN>`; comparisons use SHA-256 digests and a constant-time byte comparison. Missing runtime secret returns 503; missing/invalid credentials return 401 before a database read. Keep the key in UI memory, never source, localStorage, or public URLs.

`GET /api/admin/bookings` returns `{bookings: [{id, customerName, carBrand, phone, email, service, date, time, comment, status, createdAt}], limit: 200}` ordered by date descending and creation time ascending. Optional filters: `date=YYYY-MM-DD`, `status=pending|confirmed|cancelled`. `time` is legacy-only; new records have an empty value. Neither idempotency keys nor request hashes are exposed.

`PATCH /api/admin/bookings/{id}` accepts any non-empty subset of `{customerName, phone, email, carBrand, service, date, comment, status}`. Unknown fields (including time), empty objects, and invalid provided values return 400. Omitted fields are unchanged. Customer name is 2–100 characters, car brand 2–80, email required/valid and max 254, comment max 1000 (empty string or null clears it), phone normalized by the same helper as public booking, service one of the documented IDs, status `pending|confirmed|cancelled`. Staff do not need to submit consent again for an existing booking.

A changed date must be within the public upcoming 30-day range. An unchanged historical date is allowed, so historical bookings can have contact details or status corrected. One atomic UPDATE preserves ID, creation time, legacy time, original idempotency key and original request hash. The response is `{booking: {id, customerName, carBrand, phone, email, service, date, comment, status, createdAt}}`, without keys or hashes. A concurrent date change returns 409 `BOOKING_CHANGED` rather than overwriting another move.

Moving an active booking to a full day or reactivating a cancelled booking on a full day returns 409 `DAY_FULL` plus the target day's summary; every field in the failed update remains unchanged, including the old date. A cancelled booking may move to a full date while remaining cancelled because it does not count toward capacity. Cancellation frees a place. Same-day pending/confirmed changes on an already active record are allowed, including after staff has reduced capacity below the count. Unknown ID returns 404. No staff edit sends mail; staff communicate changes by phone.

`GET /api/admin/days?date=YYYY-MM-DD` returns the raw day-summary shape described above. It accepts valid past or future calendar dates for staff use.

`PUT /api/admin/days` with JSON `{date: "YYYY-MM-DD", capacity: 0..8}` sets a date-specific limit and returns the raw updated day summary. Non-integers and values outside 0–8 return 400; the database CHECK enforces the same bounds. Setting a limit lower than the active count is permitted, leaving records untouched and reporting remaining=0.
