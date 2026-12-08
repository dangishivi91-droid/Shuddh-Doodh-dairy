"""Move old FinanceTransaction rows into the current ledgers.

Shows what it would do unless --apply is given. Sale invoices and vendor bills
are not moved: current bills come from deliveries and collections. Running it
again does not post anything twice.

Do NOT apply it if the customers' / vendors' opening balances already include
these old receipts and payments, or they will be counted twice.
"""
from collections import Counter

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from dairy import billing, procurement
from dairy.models import (
    Customer, Dairy, Expense, ExpenseCategory, FinanceTransaction, Payment, Vendor, VendorPayment,
)


def _only(model, dairy, name):
    matches = list(model.objects.filter(dairy=dairy, name__iexact=name.strip())[:2])
    return matches[0] if len(matches) == 1 else None


def move(entry):
    """Post one old entry; returns a short outcome."""
    dairy, marker = entry.dairy, f"legacy #{entry.pk}"
    method = (entry.method or "Cash").lower()
    kind = entry.transaction_type
    if kind == FinanceTransaction.TransactionType.EXPENSE:
        if Expense.objects.filter(dairy=dairy, notes__endswith=marker).exists():
            return "already moved"
        category, _ = ExpenseCategory.objects.get_or_create(dairy=dairy, name="Old entries")
        note = f"{entry.note[:200]} {marker}".strip()
        expense = Expense.objects.create(dairy=dairy, date=entry.date, category=category, amount=entry.amount,
                                         method=method, payee=entry.party, notes=note)
        billing.audit(None, "expense.create", expense, amount=expense.amount, source=marker)
        return "expense"
    if kind == FinanceTransaction.TransactionType.CUSTOMER_RECEIPT:
        if Payment.objects.filter(idempotency_key=f"legacy-{entry.pk}").exists():
            return "already moved"
        customer = _only(Customer, dairy, entry.party)
        if not customer:
            return "skipped: no single customer with this name"
        billing.record_payment(customer, entry.amount, method, payment_date=entry.date,
                               idempotency_key=f"legacy-{entry.pk}", note=marker)
        return "customer payment"
    if kind == FinanceTransaction.TransactionType.VENDOR_PAYMENT:
        if VendorPayment.objects.filter(dairy=dairy, note=marker).exists():
            return "already moved"
        vendor = _only(Vendor, dairy, entry.party)
        if not vendor:
            return "skipped: no single vendor with this name"
        procurement.record_vendor_payment(vendor, entry.amount, method, payment_date=entry.date, note=marker)
        return "vendor payment"
    return "skipped: bills are made from deliveries and collections"


class Command(BaseCommand):
    help = "Move old finance entries into expenses, customer payments and vendor payments."

    def add_arguments(self, parser):
        parser.add_argument("dairy", help="Dairy slug")
        parser.add_argument("--apply", action="store_true", help="Save the changes (default is preview only)")

    def handle(self, *args, **options):
        dairy = Dairy.objects.filter(slug=options["dairy"]).first()
        if not dairy:
            raise CommandError("No dairy with this slug.")
        outcomes = Counter()
        with transaction.atomic():
            for entry in FinanceTransaction.objects.filter(dairy=dairy).order_by("date", "id"):
                outcome = move(entry)
                outcomes[outcome] += 1
                self.stdout.write(f"#{entry.pk} {entry.date} {entry.transaction_type} {entry.amount}: {outcome}")
            if not options["apply"]:
                transaction.set_rollback(True)
        for outcome, count in sorted(outcomes.items()):
            self.stdout.write(f"{count} x {outcome}")
        self.stdout.write("Saved." if options["apply"] else "Preview only, nothing saved. Add --apply to save.")
