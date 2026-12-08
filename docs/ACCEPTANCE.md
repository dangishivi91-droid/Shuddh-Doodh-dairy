# Acceptance criteria (requirements section 27)

| Criterion | Status | Evidence / gap |
|---|---|---|
| Dairy onboarded and run independently | Met | `tests.py` tenant tests |
| Fast multi-vendor collection with rate rules | Met | `test_procurement.py` |
| Subscriptions plan deliveries; actuals are billed | Met | `test_billing.py`, `test_commands.py` |
| Rate changes affect future only | Met | rates saved per record; billing tests |
| Ledgers reconcile to source and allocations | Met | `test_billing.py`, `test_procurement.py` |
| Partial, advance, duplicate, reversed payments | Partly | handled; failed gateway payments do not apply without a gateway |
| Inventory for purchase, sale, production, return, wastage, adjustment | Met | `test_inventory.py` |
| Mobile use, customer bills, history, requests | Partly | responsive PWA; not tested on a real phone |
| All screens in configured languages | Partly | English and Hindi; data values, some buttons, choices and server messages stay English |
| PDFs render supported scripts | Partly | browser print / save as PDF; output not checked |
| Reports reconcile and can be filtered / exported | Met | `test_finance.py` |
| Roles, audit, isolation, backup/restore verified by tests | Met on SQLite | restore test in `test_commands.py`; PostgreSQL untested |
