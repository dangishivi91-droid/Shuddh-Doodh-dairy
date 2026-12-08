# Architecture

Django REST API (`backend/`) and a React PWA (`frontend/`). One database serves many dairies;
every business table carries `dairy`, and the API filters and validates by the signed-in user's dairy.

## Entity relationship diagram

Links to `Dairy` (tenant) and `User` are left out to keep the picture readable.

```mermaid
erDiagram
    Vendor |o--o{ RateRule : vendor
    Vendor ||--o{ CollectionRecord : vendor
    RateRule |o--o{ CollectionRecord : rate_rule
    Customer ||--o{ Delivery : customer
    Product ||--o{ Delivery : product
    Subscription |o--o{ Delivery : subscription
    Invoice |o--o{ Delivery : invoice
    Product ||--o{ StockMovement : product
    CollectionRecord |o--o{ StockMovement : collection
    Delivery |o--o{ StockMovement : delivery
    ProductionBatch |o--o{ StockMovement : batch
    StockCount |o--o{ StockMovement : stock_count
    TeamMember |o--o{ Task : assignee
    Customer |o--o{ UserProfile : customer
    Vendor |o--o{ UserProfile : vendor
    Customer ||--o{ Subscription : customer
    Product ||--o{ Subscription : product
    Subscription ||--o{ SubscriptionPause : subscription
    Customer ||--o{ Invoice : customer
    Invoice ||--o{ InvoiceItem : invoice
    Product ||--o{ InvoiceItem : product
    Customer ||--o{ Payment : customer
    Payment ||--o{ PaymentAllocation : payment
    Invoice ||--o{ PaymentAllocation : invoice
    Customer ||--o{ LedgerEntry : customer
    Invoice |o--o{ LedgerEntry : invoice
    Payment |o--o{ LedgerEntry : payment
    Vendor ||--o{ VendorPayment : vendor
    Vendor ||--o{ VendorLedgerEntry : vendor
    CollectionRecord |o--o{ VendorLedgerEntry : collection
    VendorPayment |o--o{ VendorLedgerEntry : payment
    Product ||--o{ ProductionBatch : input_product
    Product ||--o{ ProductionBatch : output_product
    Product ||--o{ StockCount : product
    ExpenseCategory ||--o{ Expense : category
    Product ||--o{ PriceRule : product
    Customer |o--o{ PriceRule : customer
    Customer ||--o{ ServiceRequest : customer
    Subscription |o--o{ ServiceRequest : subscription
    Product |o--o{ ServiceRequest : product
    Customer |o--o{ PartyDocument : customer
    Vendor |o--o{ PartyDocument : vendor
    Product ||--o{ StockTransfer : product
    StockLocation |o--o{ StockTransfer : from_location
    StockLocation |o--o{ StockTransfer : to_location
    Customer ||--o{ PaymentReminder : customer
    Invoice ||--o{ PaymentReminder : invoice
```

## Data dictionary

| Table | Per dairy | Fields |
|---|---|---|
| Dairy | no | name, slug, phone, email, address, logo_url, gst_number, timezone, currency, default_language, enabled_languages, invoice_prefix, payment_due_days, allow_negative_stock, plan, subscription_ends_on, grace_days, is_active, created_at, request_cutoff_hour |
| Customer | yes | route_sequence, name, phone, whatsapp, email, address, area, route, customer_type, delivery_instructions, opening_balance, joined_on, is_active |
| Vendor | yes | name, phone, whatsapp, village, address, category, milk_type, payment_cycle, bank_account, bank_ifsc, upi_id, opening_balance, notes, joined_on, is_active |
| RateRule | yes | name, milk_type, method, fixed_rate, fat_rate, snf_rate, slabs, min_fat, min_snf, deduction_per_litre, bonus_per_litre, effective_from, effective_to, is_active, created_at |
| CollectionRecord | yes | date, shift, milk_type, quantity, fat, snf, temperature, result, rate_per_litre, unit, clr, gross_amount, deduction, bonus, net_amount, rate_source, remarks, created_at |
| Product | yes | name, category, unit, opening_stock, reorder_at, purchase_rate, sale_rate, sku, description, image_url, tax_percent, track_inventory, raw_milk_type, is_active |
| Delivery | yes | date, planned_quantity, quantity, returned_quantity, rate, area, route, status, reason, updated_at |
| StockMovement | yes | date, movement_type, quantity, note, source, created_at |
| FinanceTransaction | yes | date, transaction_type, party, amount, method, note |
| TeamMember | yes | name, role, is_active, permissions |
| Task | yes | title, module, due, status |
| UserProfile | yes | role, phone, preferred_language, created_at |
| Subscription | yes | quantity, rate, schedule, weekdays, start_date, end_date, status, created_at |
| SubscriptionPause | no | from_date, to_date, reason, created_at |
| Invoice | yes | number, period_start, period_end, invoice_date, due_date, previous_balance, subtotal, net_payable, status, void_reason, created_at |
| InvoiceItem | no | description, quantity, rate, amount |
| Payment | yes | date, amount, method, reference, idempotency_key, note, status, reverse_reason, created_at |
| PaymentAllocation | no | amount |
| LedgerEntry | yes | date, entry_type, debit, credit, note, created_at |
| AuditLog | yes | action, object_type, object_id, details, created_at |
| VendorPayment | yes | date, amount, kind, method, reference, period_start, period_end, note, status, reverse_reason, created_at |
| VendorLedgerEntry | yes | date, entry_type, payable, paid, note, created_at |
| ProductionBatch | yes | batch_no, date, input_quantity, output_quantity, wastage_quantity, notes, created_at |
| StockCount | yes | date, system_quantity, counted_quantity, variance, reason, status, created_at |
| Notification | yes | kind, title, body, link, is_read, created_at |
| Account | yes | kind, opening_balance |
| ExpenseCategory | yes | name, is_active |
| Expense | yes | date, amount, method, payee, notes, attachment, status, void_reason, created_at |
| DailyClosing | yes | date, revision, snapshot, counted, notes, created_at |
| PriceRule | yes | route, area, min_quantity, rate, effective_from, effective_to, is_active, created_at |
| ServiceRequest | yes | kind, quantity, from_date, to_date, message, status, response, decided_at, created_at |
| PartyDocument | yes | title, file, created_at |
| StockLocation | yes | name, is_active |
| StockTransfer | yes | quantity, date, note, status, reverse_reason, created_at |
| PaymentReminder | yes | amount, sent_on, channel |

## Main workflows

```mermaid
flowchart LR
  A[Vendor milk collection] -->|rate rule| B[Vendor ledger]
  A -->|accepted quantity| C[Stock]
  C --> D[Production batch] --> C
  E[Subscription] -->|daily job| F[Delivery sheet]
  F -->|actual quantity| C
  F -->|delivered| G[Monthly bill] --> H[Customer ledger]
  I[Payment] -->|allocated to oldest bills| H
  J[Expense] --> K[Daily closing]
  B --> K
  I --> K
```

## Rules that protect money and stock

- Posted bills, payments, expenses and transfers are never edited or deleted; they are voided or reversed with a reason.
- Rates are saved on each delivery and collection, so a later price change does not alter old records.
- Payments use an idempotency key and unique reference, so one payment is not posted twice.
- Posted actions are written to the audit log.
- Uploaded files are private and only downloadable through authorised API calls.

## Roles

| Role | Screens |
|---|---|
| Owner, manager | Everything in their dairy |
| Accountant | Billing, customers, vendors, procurement, sales, accounts, stock, requests, reports |
| Collection operator | Procurement, milk collection |
| Delivery staff | Delivery sheet, sales, customer requests |
| Customer | Own deliveries, bills and requests |
| Vendor | Own supply and payments |
| Super admin | Platform: dairies and plans |

## API map

All under `/api/`. See `backend/dairy/urls.py` for the full list and `backend/README.md` for what each area does.
