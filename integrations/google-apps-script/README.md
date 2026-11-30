# Google-hosted booking — schema V1

This integration runs the actual booking form and staff interface on Google Apps Script, with a private Google Spreadsheet as the shared database. It needs no VPS and no running Node server. GitHub Pages can embed the published form in an iframe. It is an Apps Script HTML form, **not** a standard Google Form: the script can atomically enforce branch/day capacity and let staff move, edit and cancel requests.

## Files

- `Code.gs`: server functions, validation, script lock, shared Sheets storage, staff authorization and acknowledgment email.
- `Index.html`: Russian public booking form and staff interface in soft blue tones. No React or dependencies.
- `appsscript.json`: V8 runtime, Europe/Moscow, owner email identity and spreadsheet/mail OAuth scopes.
- `test.mjs`: offline Node VM tests with fake Google services; it never contacts Google or sends real email.

## First setup and authorization

1. Create a **standalone** project at [Google Apps Script](https://script.google.com/). Paste `Code.gs`, add an HTML file named **Index**, and paste `Index.html`.
2. In Project Settings, enable the manifest file in the editor. Replace `appsscript.json` with the supplied file.
3. From the editor's function selector, run **`initializeBooking`** once. The underscore implementation is intentionally private and hidden from the Run dropdown. The public initializer first requires a non-empty active Google user email matching the effective executing user's email; anonymous or different users are rejected before any authorization call, setup, spreadsheet creation or property write. It then calls `ScriptApp.requireAllScopes(FULL)` so a fresh installation must grant all three existing manifest scopes rather than only spreadsheet access. The owner must authorize user identity (`userinfo.email`), Spreadsheet and Mail permissions in Google's OAuth flow. This is a required user consent step; do not bypass it. Depending on the account and deployment, Google may show an unverified-app notice or an organization policy may restrict anonymous access.
4. Setup creates a new owner-private spreadsheet and three sheets: **Bookings**, **Quotas**, **Meta**. Meta contains `schemaVersion = V1`. It sets the spreadsheet timezone to Europe/Moscow. Existing setup, records, quotas and script properties are preserved on subsequent runs.
5. Under Project Settings → **Script properties**, verify `BOOKING_SHEET_ID`, `ADMIN_TOKEN`, and `NOTIFY_EMAIL`. Notification email defaults to `rooo.rol@inbox.ru`. The staff token is two random UUIDs; copy it privately for authorized staff. It never appears in the public page, client RPC responses, URLs or logs. Setup logs only the private spreadsheet URL. Do not make the spreadsheet public or publish its sheets.

`setupBooking_` and all helper functions have a trailing underscore. Apps Script prevents `google.script.run` from invoking them. The public `initializeBooking` wrapper also checks the active and effective user identity before delegating to authorization and setup; anonymous/blank identities and identities different from the executing owner are denied. It returns the private sheet URL only to the authorized owner. The diagnostic/consent wrappers `inspectMailAccess` and `authorizeMailAccess` use the same owner check. The remaining public entry points are `doGet`, `getAvailability`, `submitBooking`, `adminList`, `adminUpdate`, and `adminSetCapacity`; every admin RPC requires the secret token. Public visitors cannot initialize storage, request owner authorization or read script properties.

## Publish and embed

1. Deploy → New deployment → **Web app**.
2. **Execute as: Me** (the owner who authorized the project).
3. **Who has access: Anyone**, including anonymous visitors. If the account only offers a restricted audience, resolve that account/organization restriction with the owner; do not claim the public form is live.
4. Finish Google's authorization/consent when requested. Copy the production URL ending in **`/exec`**. The editor-only `/dev` URL is not a public deployment.
5. Embed that URL in the main site, for example:

```html
<iframe
  src="https://script.google.com/macros/s/DEPLOYMENT_ID/exec?branch=leninsky&service=tire-change"
  title="Запись в шиномонтаж"
  style="width:100%;min-height:1150px;border:0;border-radius:20px"
  loading="lazy">
</iframe>
```

Use `branch=leninsky`, `branch=veteranov`, or `branch=avtovo`; `branchId` is also accepted. `service` accepts a documented service ID. Both query selections are validated. For staff, open **`/exec?admin=1`** directly or embed that address in the staff section. The admin flag only selects the interface; it grants no data access. Enter the staff key in the password field. The key stays only in tab memory and clears on logout/reload; never place it in a URL or localStorage.

The app opts into embedding via `HtmlService.XFrameOptionsMode.ALLOWALL`. All database RPCs run through `google.script.run` within Google's hosted page; no CORS proxy, browser-local fake database or Google API key is needed. For later code changes, update the existing deployment to a new version to preserve its `/exec` URL and stored data. Keep a private record of the project, deployment and spreadsheet ownership.

This source preparation does not itself create or deploy a Google project. The owner must complete setup, OAuth consent and deployment before a working URL can be embedded. Before deployment/connection, the main site must show an unavailable state or telephone contact and must not report saved bookings.

## Booking behavior

- Branch IDs and addresses: `leninsky` — Ленинский проспект, 141; `veteranov` — проспект Народного Ополчения, 30; `avtovo` — Краснопутиловская улица, 63. All are in Санкт-Петербург.
- Dates: today through today + 29 days in Europe/Moscow. Customers choose a day, not an exact arrival time. Required fields: branch, date, service, name (2–100), phone, car brand (2–80), valid email (max 254), explicit consent. Comment is optional, max 1000 characters.
- Services: `tire-change`, `tire-repair`, `balancing`, `wheel-straightening`, `storage`, `consultation`.
- Default capacity: **8 active requests per branch per day**, up to 24 across all three branches. Both pending and confirmed count; cancelled does not. Staff may set a branch/day integer limit **0–8**. Lowering it below the current count leaves accepted records intact and blocks further active requests.
- A shared `ScriptLock` covers the authoritative count and write, plus every staff edit, cancellation, reactivation and quota change. An unavailable/full day returns `ok:false, code:DAY_FULL` and saves nothing. A failed move leaves the whole original record unchanged. Cancellation frees the correct branch/day; a cancelled request may move to a full branch/day while remaining cancelled. Same-place pending/confirmed changes are allowed after a quota reduction.
- An accepted request is durably appended and flushed before success is returned. Its status is **pending**. The success message says staff will call soon to agree the visit, with no exact-time promise. The availability check is advisory; only the locked submission is authoritative.
- Idempotency uses a UUID request key and SHA-256 of normalized booking fields. An identical replay returns the saved ID/current status/email status, saves nothing and sends no mail. An altered replay returns CONFLICT; a cancelled replay cannot reactivate itself. Staff edits preserve ID, creation time, original key and hash. Public RPCs never return customer details, spreadsheet ID or admin token.
- Customer-controlled sheet strings are escaped against formula injection, and sheet columns use text format. Staff DTOs decode this text safely. The HTML renders all customer values using `textContent`, not HTML interpolation.

Capacity guarantees apply to writes through this single Apps Script project. Do not attach a second independently locked project to the same spreadsheet or manually add active records outside the app. Staff should use the protected interface for edits and quotas.

## Staff interface

The staff page supports branch/day filters, contact details, full editing of branch, day, name, phone, car brand, email, service, comment and status, plus cancellation and limits 0–8. A changed date must be in the upcoming 30-day window; an unchanged historical date can remain while staff correct contacts or status. No edit sends new mail: staff should tell the customer about agreed changes by phone. The app shows at most 500 matching records at once; narrow the filters for older/high-volume data.

Authorization hashes both the supplied and configured token before a constant-length comparison. The spreadsheet is not exposed to visitors. To rotate a leaked or obsolete key, set a new long random `ADMIN_TOKEN` in Script Properties and privately distribute it to staff.

## Email and quotas

After saving and releasing the capacity lock, `MailApp` sends a receipt to the customer and a notification to `NOTIFY_EMAIL`. Customer copy confirms receipt only and says staff will call. `emailStatus` is `sent`, `partial` or `failed`; `sent` means both calls were accepted by MailApp, not proof of inbox delivery. A simultaneous idempotent replay while mail is in progress may see `pending`.

The script checks the account's remaining MailApp daily recipient quota before each message and catches mail errors. Exhausted quotas or failed mail never remove a saved request. There is no automatic retry or replay-triggered resend; staff must monitor the list even if an email is absent. Account-specific sending limits, Google availability and organization restrictions still apply. This is separate from the 8/branch/day booking quota.

For read-only mail diagnosis, the owner may run **`inspectMailAccess`** in the Apps Script editor. It uses the same strict non-empty active/effective owner-email check as initialization, then only calls `MailApp.getRemainingDailyQuota()`. Execution logs contain the remaining recipient count or a sanitized caught permission/quota error; they contain no admin token, spreadsheet ID, email addresses, booking data or stack trace. It creates no request, sends no mail, changes no permissions, and requires no new OAuth scope. A permission error can indicate that `script.send_mail` was not granted in Google's granular OAuth consent even if spreadsheet access was granted; a successful quota check does not prove email delivery. Do not send another test booking merely to diagnose permissions.

If the quota check reports that `script.send_mail` is missing, the owner can run **`authorizeMailAccess`** in the editor. After the owner-only check, it calls `ScriptApp.requireScopes(FULL, ['https://www.googleapis.com/auth/script.send_mail'])`. Google's granular consent may interrupt execution until the owner explicitly grants that existing scope; after consent, run it again. Once granted, it returns the read-only quota check. It sends no email and creates no booking. The manifest remains exactly the same three scopes; no Gmail inbox access or additional OAuth scope is introduced. See Google's official [granular scopes guidance](https://developers.google.com/apps-script/concepts/scopes) and [ScriptApp requireScopes/requireAllScopes reference](https://developers.google.com/apps-script/reference/script/script-app).

## Offline QA

From the repository root:

```text
node integrations/google-apps-script/test.mjs
```

The test runs `Code.gs` in a Node VM with fake Session, SpreadsheetApp, ScriptProperties, LockService, Utilities and MailApp. It checks anonymous/blank/different-user initialization rejection before storage creation, owner initialization and repeated-setup preservation/privacy, all 24 independent places and ninth rejection in each branch, locked reads/writes, no mail under the lock, idempotency and altered replay, cancellation, branch moves and rollback on full days, quota reduction/closure, input validation, protected admin access, formula escaping, mail quota/failure and storage failure. It makes no network requests and sends no real messages. These tests validate the implementation; a deployed Google project still needs owner-authorized functional verification. Do not send real test notifications to the business or arbitrary customer addresses.
