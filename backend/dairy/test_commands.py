from datetime import date
from decimal import Decimal
from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from . import billing
from .models import Customer, Expense, FinanceTransaction, Payment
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
