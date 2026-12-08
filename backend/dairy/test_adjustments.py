from datetime import date, timedelta
from decimal import Decimal

from rest_framework.test import APITestCase

from . import adjustments, billing, finance, reminders
from .models import Adjustment, Customer, Delivery, Invoice, Product
from .test_finance import account
from .test_utils import test_dairy

TODAY = date.today()
D = Decimal


class AdjustmentTests(APITestCase):
    def setUp(self):
        self.dairy = test_dairy()
        self.customer = Customer.objects.create(dairy=self.dairy, name="Ramesh", discount_percent=D("10"))
        self.product = Product.objects.create(dairy=self.dairy, name="Ghee", unit="kg", sale_rate=D("100"),
                                              tax_percent=D("5"), opening_stock=D("50"))
        self.client.force_authenticate(account("9000000001", "owner"))

    def bill(self):
        Delivery.objects.create(dairy=self.dairy, customer=self.customer, product=self.product, date=TODAY,
                                quantity=D("2"), rate=D("100"), status="Delivered")
        return billing.create_invoice(self.customer, TODAY, TODAY)

    def post(self, **data):
        return self.client.post("/api/adjustments/", {"customer": self.customer.id, **data}, format="json")

    def test_bill_has_discount_and_tax_lines(self):
        self.dairy.tax_enabled = True
        self.dairy.save()
        invoice = self.bill()
        amounts = {i.kind: i.amount for i in invoice.items.all()}
        self.assertEqual(amounts, {"item": D("200.00"), "discount": D("-20.00"), "tax": D("9.00")})
        self.assertEqual(invoice.subtotal, D("189.00"))
        self.assertEqual(billing.customer_balance(self.customer), D("189.00"))

    def test_credit_note_on_a_paid_bill_becomes_advance_and_can_be_refunded(self):
        invoice = self.bill()  # 180 after discount
        billing.record_payment(self.customer, "180", "cash")
        self.assertEqual(self.post(kind="credit", amount="500", reason="x", invoice=invoice.id).status_code, 400)
        self.assertEqual(self.post(kind="credit", amount="30", invoice=invoice.id).status_code, 400)
        made = self.post(kind="credit", amount="30", reason="Spoiled", invoice=invoice.id)
        self.assertEqual(made.status_code, 201, made.data)
        self.assertEqual(billing.customer_balance(self.customer), D("-30.00"))
        self.assertEqual(billing.unallocated_advance(self.customer), D("30.00"))
        self.assertEqual(billing.invoice_due(invoice), D("0.00"))
        self.assertEqual(self.post(kind="refund", amount="31", reason="r", method="cash").status_code, 400)
        refund = self.post(kind="refund", amount="30", reason="Returned", method="cash")
        self.assertEqual(refund.status_code, 201, refund.data)
        self.assertEqual(billing.customer_balance(self.customer), D("0.00"))
        self.assertEqual(billing.unallocated_advance(self.customer), D("0.00"))
        self.assertEqual(finance.account_balances(self.dairy, TODAY)["cash"], D("150.00"))
        with self.assertRaises(billing.BillingError):
            billing.reverse_payment(invoice.customer.payments.get(), "wrong")
        with self.assertRaises(billing.BillingError):
            billing.void_invoice(invoice, "wrong")
        url = f"/api/adjustments/{refund.data['id']}/reverse/"
        self.assertEqual(self.client.post(url, {"reason": "Not given"}).data["status"], "reversed")
        self.assertEqual(billing.unallocated_advance(self.customer), D("30.00"))

    def test_late_fee_once_and_reminder_timing(self):
        self.dairy.late_fee_amount = D("25")
        self.dairy.late_fee_after_days = 3
        self.dairy.reminder_days_before = 2
        self.dairy.save()
        invoice = self.bill()
        due = invoice.due_date
        self.assertEqual(len(reminders.send_due(self.dairy, due - timedelta(days=5))), 0)
        self.assertEqual(len(reminders.send_due(self.dairy, due - timedelta(days=2))), 1)
        self.assertEqual(len(reminders.send_due(self.dairy, due)), 1)
        self.assertEqual(adjustments.apply_late_fees(self.dairy, due + timedelta(days=3)), 0)
        self.assertEqual(adjustments.apply_late_fees(self.dairy, due + timedelta(days=4)), 1)
        self.assertEqual(adjustments.apply_late_fees(self.dairy, due + timedelta(days=5)), 0)
        self.assertEqual(billing.customer_balance(self.customer), D("205.00"))
        self.assertEqual(Adjustment.objects.count(), 1)
        self.assertEqual(Invoice.objects.count(), 1)

class BillingCycleTests(APITestCase):
    def test_periods_follow_the_cycle(self):
        day = date(2026, 6, 1)  # a Monday and the 1st
        self.assertEqual(billing.cycle_period("weekly", day), (date(2026, 5, 25), date(2026, 5, 31)))
        self.assertEqual(billing.cycle_period("fortnightly", day), (date(2026, 5, 16), date(2026, 5, 31)))
        self.assertEqual(billing.cycle_period("fortnightly", date(2026, 6, 16)), (date(2026, 6, 1), date(2026, 6, 15)))
        self.assertEqual(billing.cycle_period("monthly", day), (date(2026, 5, 1), date(2026, 5, 31)))
        self.assertIsNone(billing.cycle_period("monthly", date(2026, 6, 2)))
        self.assertIsNone(billing.cycle_period("weekly", date(2026, 6, 2)))
