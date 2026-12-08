# Product requirements: Shuddh Doodh Dairy

## Goal
One system for a dairy to buy milk from vendors, make and sell products, deliver to
subscribers, bill them, collect money and close each day. It serves many dairies,
each seeing only its own data.

## Users
Platform super admin, dairy owner, manager, accountant, collection operator,
delivery staff, customer and vendor.

## Scope built
| Module | What it does |
|---|---|
| Accounts and tenants | Mobile login, roles, dairy onboarding, plans, suspension, settings |
| Procurement | Quick milk entry, rate rules (fixed, fat, fat+SNF, slab), vendor ledger and payments |
| Inventory | Stock from collections and deliveries, production batches, counts with approval, branches |
| Sales and billing | Subscriptions, delivery sheet (works offline), special prices, bills, payments, ageing, reminders |
| Self-service | Customer requests with cut-off time, customer page, vendor portal |
| Money | Expenses with bill upload, accounts, profit and cash view, daily closing |
| Reports | Charts and 18 reports with filters, CSV and print/PDF |
| Data | Customer and vendor CSV import, private documents, audit log, backup command |
| Language | English and Hindi |

## Not built (needs an outside provider or a decision)
- SMS, WhatsApp and push messages; OTP login
- Online payment gateway and provider UPI QR
- Milk analyzer / weighing machine integration
- Native mobile apps (the web app installs as a PWA)
- Language manager screen, more than two languages, per-language product names
- Configurable reminder timing (before/on due date), templates and selected-customer sending
- Credit notes, refunds and accounting-software export beyond CSV

## Assumptions
- Currency is rupees; weeks start on Monday.
- Deliveries, collections and production happen at the main stock location.
- Server dates follow `DJANGO_TIME_ZONE` (default Asia/Kolkata).
