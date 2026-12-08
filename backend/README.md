# Dairy backend configuration

The backend requires `DJANGO_SECRET_KEY` and reads its settings from environment variables. Generate a local development key with:

```powershell
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

Set that value as `DJANGO_SECRET_KEY` before starting Django. For local development, set `DJANGO_DEBUG=true` and use the localhost host/origin values shown in `.env.example`. The example file is documentation only; Django does not load it automatically.

In production, keep `DJANGO_DEBUG=false`, set a unique secret key, set `DJANGO_ALLOWED_HOSTS` and `DJANGO_CORS_ALLOWED_ORIGINS` to the actual deployment hosts, and serve the backend over HTTPS. SSL redirects, secure session/CSRF cookies, and a one-year HSTS policy are enabled when debug mode is off. If copying `.env.example`, change `DJANGO_SECURE_HSTS_SECONDS=0` to `31536000`. Only enable HSTS for subdomains or preload after confirming every affected host supports HTTPS.

The console email backend is used in development. Production defaults to SMTP; set `DJANGO_EMAIL_HOST`, credentials, port, and TLS options before sending email. `.env.example` lists the available mail and HSTS variables.

The local workspace runs without a Clerk sign-in gate. Clerk environment variables are not required for local frontend or API access.

The frontend reads `VITE_API_BASE_URL` from its environment. Copy `frontend/.env.example` to `.env` when overriding the Django API address, then restart Vite.

For local development in PowerShell, configure backend values from `.env.example` in the same terminal, run `python manage.py migrate` and `python manage.py runserver` from `backend`, then run `npm run dev` from `frontend`. The migration adds the API token table and does not delete existing dairy data.

The API uses the configured Django database. Existing database records are not deleted or seeded as part of this connection.

The local API is open to the running frontend. Add authentication and restrict `DEFAULT_PERMISSION_CLASSES` before exposing this installation outside a trusted local network.

## Login and roles

People sign in with their **mobile number and password**. The API uses DRF token authentication and every endpoint except `/api/` and the sign-in/sign-up endpoints requires a logged-in user, in development too.

Roles (stored on `UserProfile.role`) and what they can do:

| Role | Access |
|---|---|
| owner, manager | Everything |
| accountant | Read all operations data, add/edit finance transactions |
| collection | Record milk collections, add vendors |
| delivery | Record deliveries, add walk-in customers |
| customer | Only `/api/me/` (own deliveries, bills and payments) |

Customers create their own account from the Sign up page. Create the first owner account with:

```powershell
python manage.py create_account --role owner --name "Owner Name" --phone 98XXXXXXXX
```

The owner or a manager can then add staff logins through `POST /api/auth/staff/`. Running `seed_data.py` also creates demo logins for local development; the numbers and password are listed at the bottom of that file.

Login and sign-up are rate limited to 10 attempts per minute per IP (`DJANGO_AUTH_THROTTLE_RATE`).

## Subscriptions, delivery and billing

The daily flow is: **Subscription → Delivery sheet → Actual delivery → Monthly bill → Payment → Customer ledger**.

- **Subscriptions** (`/api/subscriptions/`): product, quantity, optional customer rate, schedule (every day, Monday–Saturday, selected weekdays, alternate days), start/end date. Pause with a date range, resume or cancel.
- **Delivery sheet** (`POST /api/deliveries/generate/ {date}`): creates one *Pending* delivery per due subscription; paused days are skipped and running it twice never duplicates. Delivery staff update the actual quantity and status (Delivered, Extra, Not delivered, Customer absent, Skipped, Returned, Cancelled). The rate is saved on each delivery, so later price changes never change old deliveries.
- **Bills** (`POST /api/invoices/generate/ {period_start, period_end, customer?}`): only *Delivered* and *Extra* items that are not billed yet are charged. A billed delivery is locked. Bills are never deleted; `POST /api/invoices/{id}/void/ {reason}` voids a bill, writes a reversing ledger entry and frees its deliveries.
- **Payments** (`/api/payments/`): cash, UPI, bank, cheque or online. Send an `Idempotency-Key` header (the app does) so a double click or repeated gateway callback posts once; a reference number can only be used once. Money is applied to the oldest unpaid bill first and any extra stays as an advance. `POST /api/payments/{id}/reverse/ {reason}` reverses a payment.
- **Ledger** (`GET /api/customers/{id}/ledger/`): opening balance, every bill, payment and correction with a running balance. `GET /api/reports/ageing/` shows outstanding by 0–30/31–60/61–90/90+ days.
- Every bill, void, payment, reversal and subscription change is written to `/api/audit-logs/` (owner/manager only).

Older entries in **Finance → Sale invoice / Customer receipt** are kept as they are and are not part of the new ledger.

## Multiple dairies (SaaS tenants)

Each dairy is a `Dairy` record. Every customer, vendor, product, collection, delivery, stock movement, finance entry, subscription, bill, payment, ledger row and audit row belongs to one dairy. Isolation is enforced on the server (`dairy/tenancy.py`): lists only return the signed-in user's dairy, new rows are stamped with it, and links to another dairy's records are rejected. A suspended dairy, or one whose plan ended more than `grace_days` ago, is blocked from the API.

- Existing data was moved into a default dairy, `shuddh-doodh`, by migration `0006`.
- **Super admin** (role `superadmin`, no dairy) uses `/api/platform/dairies/` (the **Platform** page) to onboard a dairy together with its owner login, change plan and expiry, and suspend or activate it. Super admins cannot read any dairy's business data.
- **Owner/manager** edit their dairy profile (name, GST, address, logo, bill prefix, payment days, default language) on the **Settings** page (`/api/dairy/`). They cannot change their own plan or suspension.
- Customer sign-up asks the customer to choose a dairy when more than one exists (`/api/dairies/public/`).
- Command line: `python manage.py create_dairy --name "Gokul Dairy"` then `python manage.py create_account --role owner --dairy gokul-dairy --name ... --phone ...`. A super admin is created with `--role superadmin` (no `--dairy`).

A mobile number can belong to only one login, so the same person cannot be a customer of two dairies with one number yet.

## Milk procurement, rate rules and vendor settlement

- **Vendors** now have WhatsApp, category, payment cycle, bank/IFSC/UPI (visible to owner, manager and accountant only), opening balance and notes.
- **Rate rules** (`/api/rate-rules/`, owner/manager edit): fixed rate, fat-based, fat + SNF formula or slab chart, with minimum fat/SNF, a per-litre cut below the minimum and a per-litre bonus, plus effective-from/to dates. The most specific rule wins (vendor + milk type → vendor → milk type → all), newest start date first.
- **Collections** are priced when saved: rate, gross, deduction, bonus and net payable plus the rule used are stored on the record, so later rule changes never recalculate history. Rejected milk is recorded with ₹0. Only owner/manager can type a manual rate when a rule exists. `POST /api/collections/quote/` previews the amounts.
- Editing a saved collection needs a `correction_reason`; the old values go to the audit log and only the difference is posted to the vendor ledger. Deleting needs owner/manager and a `?reason=`. Staff without full access cannot enter records older than yesterday.
- **Vendor ledger and payments** (`/api/vendor-payments/`): payments and advances by cash/UPI/bank/cheque, duplicate reference blocked, reversal with reason. `GET /api/vendors/{id}/statement/?from=&to=` gives opening/closing balance, every entry and quantity/fat/SNF summary; `GET /api/reports/vendor-payables/` lists what is owed to each vendor.
- The **Procurement** page has a keyboard-first quick entry (Enter saves and jumps to the next vendor), rate rules, vendor payments and statements.

## Stock and production

Stock is never typed in as a number. It is opening stock plus the signed sum of
stock movements, and every automatic movement links back to what caused it.

- **Collections** add accepted milk to a "Raw <milk type>" product (created
  automatically). Rejected milk adds nothing. Corrections and deletions post an
  Adjustment for the difference.
- **Deliveries** take stock out when marked Delivered or Extra. Changing the
  status back (absent, returned, cancelled) posts a Return.
- **Production batches** (`/api/production-batches/`, owner/manager) post
  Consumption of the input, Production of the output and any Wastage, and keep
  the actual yield. Batches are not edited; fix mistakes with an adjustment.
- **Stock counts** (`/api/stock-counts/`) record the physical count against the
  system figure. The difference only changes stock when an owner or manager
  approves it (`/approve/`, needs a reason) and can be rejected (`/reject/`).
- **Manual movements** are append-only. Stock cannot go below zero unless the
  dairy turns on `allow_negative_stock`.
- `GET /api/reports/stock-summary/?from=YYYY-MM-DD&to=YYYY-MM-DD` gives opening,
  in/out by type, closing, low-stock flag and value per product.

The **Stock & production** page (`/stock`) shows all of this.

## Notifications, Hindi and CSV export

- **In-app notifications**: customers hear about new or cancelled bills and
  payments, vendors about milk received and payments, owners and managers about
  low stock and stock counts waiting for approval. `GET /api/notifications/`,
  `POST /api/notifications/read/`. SMS, WhatsApp and push are not sent yet; they
  need a provider account.
- **Hindi**: the हिंदी button switches the menu, login, delivery sheet and
  customer account pages. Other screens are still English. Add strings in
  `frontend/src/i18n/hi.js`.
- **CSV export**: billing, vendor and stock tables have an "Export CSV" button
  that downloads what is on screen (opens in Excel).

## Expenses, profit view and daily closing

- Expenses (`/api/expenses/`) have a category, payee and an optional bill
  (PDF/JPG/PNG, 5 MB). Bills are stored in `private_media/` and only downloaded
  through the API. Posted expenses are voided with a reason, never deleted.
- Assumptions: one money account per kind (cash, UPI/online, bank/cheque);
  sales are delivered quantity x delivery rate; purchase cost is net milk
  payable. The margin is an estimate: stock and production cost are not valued.
- `/api/daily-closing/` snapshots the day's stock and money. A counted amount
  that differs needs a reason. Later changes are listed against the closing, and
  closing again (owner/manager) adds a revision.

## Customer and vendor self-service, special prices, offline delivery

- Customers ask for pause, quantity change, extra product, address change or
  raise a complaint (`/api/me/requests/`). Staff approve or reject on the
  Customer requests page; nothing changes before approval. Requests for tomorrow
  close at the dairy's cut-off hour.
- Vendors get a login from Procurement, Vendor statement, and see only their own
  milk, quality, statement and payments (`/api/me/supply/`).
- Special prices (`/api/price-rules/`) by customer, route, area and minimum
  quantity with start/end dates. Order: subscription rate, customer, route,
  area, product price.
- Delivery sheet: stop order per customer, and changes made without network are
  queued on the device. A queued change is refused if someone else changed that
  delivery meanwhile.

## Dashboard and reports

The Reports page has charts and 18 reports (`/api/reports/list/`,
`/api/reports/run/<key>/?from=&to=`) with period presets, search, sorting,
pages, totals, CSV (opens in Excel) and print / save as PDF.

## Imports, branches, reminders and operations

- Customer/vendor CSV import (`/api/imports/<customers|vendors>/`) previews first and skips duplicates.
- Documents (`/api/documents/`) are private: owner, manager and accountant only.
- Branch stock: `/api/stock-locations/`, `/api/stock-transfers/`; the total never changes on a transfer.
- `run_daily_jobs`, `backup_data` and `import_legacy_finance` are described in `docs/DEPLOYMENT.md`.
- Design notes are in `docs/`.
