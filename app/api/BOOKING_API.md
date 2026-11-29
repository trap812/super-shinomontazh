# Booking API

## External frontend / GitHub Pages

GitHub Pages serves only the static frontend; it cannot run this Worker or a shared D1 database. The frontend's `API_BASE` must point to a separately deployed, publicly reachable HTTPS backend with these routes, D1 bindings/migrations and runtime secrets. Leaving API_BASE empty or leaving the backend undeployed does not enable booking; the UI must show its unavailable state and telephone contact, never a fake successful save. This change prepares cross-origin access but does not deploy a new backend or configure any runtime value.

Opt in with backend runtime `PUBLIC_SITE_ORIGIN=https://trap812.github.io`. This is a single exact origin (scheme + host + optional port), without a path, trailing slash, username/password, wildcard, or comma-separated list. A GitHub repository path such as `/super-shinomontazh/` is not part of an origin. Invalid or absent configuration enables no external origins and preserves the previous same-origin CSRF behavior. Different paths on the same origin are not separate CORS audiences.

The Worker wraps known API routes, including validation, authorization, capacity, and temporary-failure responses. Only the exact configured Origin receives `Access-Control-Allow-Origin`, with `Vary: Origin`; no wildcard or `Access-Control-Allow-Credentials` is used. Browser requests should use `credentials: "omit"`; staff still send `Authorization: Bearer <ADMIN_TOKEN>` explicitly. CORS does not replace staff authentication or the database capacity triggers.

The shared booking validators and `safeSameOrigin(request, publicSiteOrigin?)` stay pure and browser-bundle compatible: they do not import Cloudflare runtime bindings. Only server route modules read `env.PUBLIC_SITE_ORIGIN` and pass it explicitly to the write-origin check (public booking POST, staff PATCH, and staff day-limit PUT). The Worker wrapper separately uses its own runtime environment argument.

OPTIONS preflights are handled without invoking booking or mail code: availability supports GET; public bookings POST; staff list GET; staff booking detail PATCH; staff day limits GET/PUT. OPTIONS is included for every listed route. Allowed request headers are Content-Type, Authorization and Idempotency-Key. Unsupported requested methods return 405, unsupported headers 400, and an unapproved cross-origin preflight 403. Same-origin requests remain supported. The exact configured frontend may submit POST/PATCH/PUT even when Sec-Fetch-Site is cross-site; any other cross-site write retains the previous rejection behavior.

## Daily capacity and migrations

The shared D1 binding is `DB`. Booking is by branch and day, with no exact time. Required branch IDs are `leninsky`, `veteranov`, and `avtovo`, validated using the shared `lib/branches.ts` catalog. Each branch independently accepts up to 8 active requests per day (up to 24 across all three). Staff may set a branch/date-specific integer limit from 0 through 8. Both `pending` and `confirmed` count; `cancelled` does not. Public dates use Europe/Moscow and run from today through today + 29 days.

Preserve all applied migrations including `0000` and `0001`. The previous daily-capacity migration added car_brand and removed the old time-slot index. Generate a NEW branch migration: add `bookings.branch_id NOT NULL DEFAULT 'leninsky'`; rebuild `daily_limits` with `branch_id NOT NULL DEFAULT 'leninsky'` and composite primary key `(branch_id,date)`, preserving every existing date/capacity under leninsky. Daily limits enforce integer capacity 0–8 and valid branch IDs. The booking branch is API-validated; avoiding a new booking CHECK prevents an unnecessary booking-table rebuild.

Use the exact SQL in `app/api/BRANCH_CAPACITY.sql`: DROP the two old capacity triggers BEFORE rebuilding daily_limits (avoids transient invalid trigger references during SQLite table rename), and CREATE the two branch-scoped replacements AFTER table changes. Drizzle does not generate these triggers. Do not reapply the older unscoped `DAILY_CAPACITY.sql` or modify any applied migration.

The INSERT trigger enforces capacity within the same SQLite write operation, counting only the target branch and date, including concurrent requests. An existing idempotency key bypasses the count trigger so an identical replay remains successful on a full date; the unique key and request hash still prevent duplicates or altered retries. The UPDATE trigger enforces the target branch/date capacity when reactivating a cancelled request or changing date or branch. It excludes the row being updated. Changing an already active request between pending/confirmed on the same branch/date remains allowed after staff lowers a limit below its existing count. Cancellation frees capacity only in that branch. Lowering a limit never deletes or cancels existing requests or affects another branch's quota.

The legacy `time` column is retained unchanged for old records. New requests explicitly store `time: ''`. Old requests, including those with old times or empty legacy car brands, remain in the database and count toward daily capacity.

## Public availability

`GET /api/availability?branchId=leninsky&date=2026-12-01`

Both branchId and date are mandatory. Returns `{branchId, date, capacity, booked, remaining, available, busy, message, minDate, maxDate, timezone}` scoped to that branch/date. `remaining = max(0, capacity - booked)`, `available = remaining > 0`, `busy = remaining === 0`. No time slots or customer information are returned. Missing/invalid branches and invalid/out-of-range dates return 400; database failure returns 503. Availability is advisory; the database trigger makes the authoritative acceptance decision.

## Submit

`POST /api/bookings`, `Content-Type: application/json`.

Body: `{branchId, customerName, carBrand, phone, email, service, date, comment?, consent: true, idempotencyKey}`. branchId is mandatory and must be one of the three catalog IDs; it is included in the request hash. There is no required time field; any legacy supplied time is ignored. Customer name is mandatory, 2–100 characters; car brand is mandatory, 2–80 characters. Email is mandatory, max 254 characters. Comment max 1000. Russian 8/10-digit phone formats normalize to +7; international numbers with 10–15 digits are accepted. Service IDs: `tire-change`, `tire-repair`, `balancing`, `wheel-straightening`, `storage`, `consultation`.

The idempotency key is 16–100 ASCII letters, digits, underscores or hyphens (a UUID works), alternatively supplied in `Idempotency-Key`. Reuse it to retry the exact same request. Editing the form or creating another request needs a new key.

201 returns `{id, status: "pending", message, emailStatus}` only after D1 saves the request. The message says the staff member will call soon to agree the visit. No exact arrival time is promised. An identical active replay returns 200 and `repeated: true`, without creating a second record or sending mail. It returns the actual current status and read-only outbox delivery status, with no customer details; staff edits are never overwritten. An altered replay returns 409. A cancelled replay returns 409 `BOOKING_CANCELLED` and cannot silently reopen a request.

When capacity is reached, returns 409 `{error, code: "DAY_FULL", ...daySummary}`; the message says all online-booking places are occupied and suggests another date or calling. Capacity 0 instead says online booking is closed for the day. Invalid input returns 400, cross-origin browser requests 403, incorrect content type 415, excessive body 413, database failure 503. `GET /api/bookings` returns 405 and never lists personal details.

## Email

Runtime secrets: `RESEND_API_KEY`, `MAIL_FROM` (a sender verified in Resend), optional `BOOKING_NOTIFICATION_EMAIL` (defaults to `rooo.rol@inbox.ru`). Never commit credentials or test with live email credentials/real recipients. Without the first two values, the request still saves as pending and `emailStatus` is `not_configured`.

The customer acknowledgment contains the selected branch's name, address, first contact phone and map URL from `lib/branches.ts`, chosen day, service, car brand, and cancellation/change by phone. Санкт-Петербург is prefixed to the catalog street address. It says staff will call soon, and explicitly does not confirm an exact time. The business notification includes the branch, car brand and callback contact details.

Delivery state and attempts persist in `email_outbox`; atomic claims and provider idempotency keys guard concurrent sends. Only the initial successful insert calls the notification workflow. Identical POST retries inspect delivery state without sending or retrying emails, so they cannot mail stale original contact details after staff edits. Missing outbox rows or in-progress delivery return `pending`. There is no automatic outbox scheduler or public retry endpoint. `emailStatus` is `sent`, `partial`, `failed`, `not_configured`, or `pending`; `sent` means both send requests were accepted by Resend API, not proof of inbox delivery. Email failure never removes the request.

## Staff API

Every staff request requires `Authorization: Bearer <ADMIN_TOKEN>`; comparisons use SHA-256 digests and a constant-time byte comparison. Missing runtime secret returns 503; missing/invalid credentials return 401 before a database read. Keep the key in UI memory, never source, localStorage, or public URLs.

`GET /api/admin/bookings` returns `{bookings: [{id, branchId, customerName, carBrand, phone, email, service, date, time, comment, status, createdAt}], limit: 200}` ordered by date descending and creation time ascending. Optional filters: `branchId=leninsky|veteranov|avtovo`, `date=YYYY-MM-DD`, `status=pending|confirmed|cancelled`. Omitting branchId lists all branches for staff; an invalid supplied branch returns 400. `time` is legacy-only; new records have an empty value. Neither idempotency keys nor request hashes are exposed.

`PATCH /api/admin/bookings/{id}` accepts any non-empty subset of `{branchId, customerName, phone, email, carBrand, service, date, comment, status}`. branchId must be a supported catalog ID. Unknown fields (including time), empty objects, and invalid provided values return 400. Omitted fields are unchanged. Customer name is 2–100 characters, car brand 2–80, email required/valid and max 254, comment max 1000 (empty string or null clears it), phone normalized by the same helper as public booking, service one of the documented IDs, status `pending|confirmed|cancelled`. Staff do not need to submit consent again for an existing booking.

A changed date must be within the public upcoming 30-day range. An unchanged historical date is allowed, so historical bookings can have contact details or status corrected. One atomic UPDATE preserves ID, creation time, legacy time, original idempotency key and original request hash. The response is `{booking: {id, branchId, customerName, carBrand, phone, email, service, date, comment, status, createdAt}}`, without keys or hashes. Optimistic matching of both original branch and date returns 409 `BOOKING_CHANGED` if another staff member moves the booking during the update.

Moving an active booking to a full target branch/date or reactivating a cancelled booking there returns 409 `DAY_FULL` plus that target branch/day's summary; every field in the failed update remains unchanged, including the old branch and date. A cancelled booking may move to a full branch/date while remaining cancelled because it does not count toward capacity. Cancellation frees one place only for its branch/day. Same-branch/day pending/confirmed changes on an already active record are allowed, including after staff has reduced capacity below the count. Unknown ID returns 404. No staff edit sends mail; staff communicate changes by phone.

`GET /api/admin/days?branchId=leninsky&date=YYYY-MM-DD` requires both parameters and returns the raw branch/day-summary shape described above. It accepts valid past or future calendar dates for staff use.

`PUT /api/admin/days` with JSON `{branchId: "leninsky", date: "YYYY-MM-DD", capacity: 0..8}` sets a limit for that branch/date only and returns its raw updated summary. branchId is mandatory. Non-integers and values outside 0–8 return 400; the database CHECK enforces the same bounds. Setting a limit below the active count is permitted, leaving records untouched and reporting remaining=0. Another branch's same-day limit and count are unaffected.
