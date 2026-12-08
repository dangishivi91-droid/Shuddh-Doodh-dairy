import tempfile
import zipfile
from datetime import date, timedelta
from decimal import Decimal
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.test import TestCase, TransactionTestCase

from . import billing
from .models import (
    Customer, Delivery, Expense, FinanceTransaction, Invoice, Payment, PaymentReminder, Product, Subscription,
)
from .test_utils import test_dairy


class LegacyImportTests(TestCase):
    def test_preview_saves_nothing_and_apply_is_not_repeated(self):
        dairy = test_dairy()
        customer = Customer.objects.create(dairy=dairy, name="Ramesh")
        for kind, party, amount in (("Customer receipt", "ramesh", "100"), ("Expense", "Diesel", "40"),
                                    ("Sale invoice", "Ramesh", "500"), ("Vendor payment", "Nobody", "10")):
            FinanceTransaction.objects.create(dairy=dairy, date=date.today(), transaction_type=kind,
                                              party=party, amount=Decimal(amount), method="Cash")

        def run(*args):
            out = StringIO()
            call_command("import_legacy_finance", dairy.slug, *args, stdout=out)
            return out.getvalue()

        self.assertIn("nothing saved", run())
        self.assertEqual((Payment.objects.count(), Expense.objects.count()), (0, 0))
        run("--apply")
        self.assertIn("2 x already moved", run("--apply"))
        self.assertEqual((Payment.objects.count(), Expense.objects.count()), (1, 1))
        self.assertEqual(billing.customer_balance(customer), Decimal("-100.00"))


class DailyJobsTests(TestCase):
    def test_deliveries_bills_and_reminders_are_not_repeated(self):
        dairy = test_dairy()
        customer = Customer.objects.create(dairy=dairy, name="Sita")
        product = Product.objects.create(dairy=dairy, name="Milk", unit="L", sale_rate=Decimal("60"),
                                         opening_stock=Decimal("100"))
        first = date.today().replace(day=1)
        last_month = first - timedelta(days=1)
        Subscription.objects.create(dairy=dairy, customer=customer, product=product, quantity=Decimal("1"),
                                    start_date=first)
        Delivery.objects.create(dairy=dairy, customer=customer, product=product, date=last_month,
                                quantity=Decimal("2"), rate=Decimal("60"), status="Delivered")

        def run(day, *args):
            call_command("run_daily_jobs", f"--date={day}", *args, stdout=StringIO(), stderr=StringIO())

        for _ in range(2):
            run(first, "--bill")
        self.assertEqual(Invoice.objects.count(), 1)
        self.assertEqual(Delivery.objects.filter(date=first).count(), 1)
        later = Invoice.objects.get().due_date + timedelta(days=1)
        for day in (later, later, later + timedelta(days=3)):
            run(day, "--remind")
        self.assertEqual(PaymentReminder.objects.count(), 1)
        run(later + timedelta(days=7), "--remind")
        self.assertEqual(PaymentReminder.objects.count(), 2)


class BackupTests(TransactionTestCase):
    def test_backup_restores_into_an_emptied_database(self):
        dairy = test_dairy("backup-dairy")
        Customer.objects.create(dairy=dairy, name="Geeta")
        with tempfile.TemporaryDirectory() as folder:
            out = StringIO()
            call_command("backup_data", folder, stdout=out)
            with zipfile.ZipFile(out.getvalue().strip()) as archive:
                archive.extract("data.json", folder)
            call_command("flush", verbosity=0, interactive=False)
            self.assertEqual(Customer.objects.count(), 0)
            call_command("loaddata", str(Path(folder) / "data.json"), verbosity=0)
        self.assertEqual(Customer.objects.get().dairy.slug, "backup-dairy")
