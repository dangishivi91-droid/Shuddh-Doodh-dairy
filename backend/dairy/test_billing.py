from datetime import date
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from . import billing
from .test_utils import test_dairy
from .models import (
    Customer, Delivery, Invoice, LedgerEntry, Payment, Product, Subscription,
    SubscriptionPause, UserProfile,
)


def owner():
    user = User.objects.create_user(username="9000000001", password="x")
    UserProfile.objects.create(dairy=test_dairy(), user=user, phone="9000000001", role="owner")
    return user


class ScheduleTests(APITestCase):
    def setUp(self):
        self.customer = Customer.objects.create(dairy=test_dairy(), name="Ramesh")
        self.milk = Product.objects.create(dairy=test_dairy(), name="Cow milk", sale_rate=Decimal("60"))

    def sub(self, **kw):
        data = dict(customer=self.customer, product=self.milk, quantity=Decimal("2"),
                    start_date=date(2026, 12, 1))
        data.update(kw)
        return Subscription.objects.create(dairy=test_dairy(), **data)

    def test_schedules(self):
        sunday, monday, tuesday = date(2026, 12, 6), date(2026, 12, 7), date(2026, 12, 8)
        self.assertFalse(billing.runs_on(self.sub(schedule="mon_sat"), sunday))
        self.assertTrue(billing.runs_on(self.sub(schedule="mon_sat"), monday))
        weekdays = self.sub(schedule="weekdays", weekdays=[0, 2])
        self.assertTrue(billing.runs_on(weekdays, monday))
        self.assertFalse(billing.runs_on(weekdays, tuesday))
        alternate = self.sub(schedule="alternate")
        self.assertTrue(billing.runs_on(alternate, date(2026, 12, 3)))
        self.assertFalse(billing.runs_on(alternate, date(2026, 12, 4)))
        self.assertFalse(billing.runs_on(self.sub(end_date=date(2026, 12, 5)), sunday))

    def test_generate_is_idempotent_and_skips_pauses(self):
        sub = self.sub()
        paused = self.sub(customer=Customer.objects.create(dairy=test_dairy(), name="Sita"))
        SubscriptionPause.objects.create(subscription=paused, from_date=date(2026, 12, 7), to_date=date(2026, 12, 9))

        created, skipped = billing.generate_deliveries(date(2026, 12, 8), test_dairy())
        again, _ = billing.generate_deliveries(date(2026, 12, 8), test_dairy())

        self.assertEqual((created, skipped, again), (1, 1, 0))
        delivery = Delivery.objects.get()
        self.assertEqual(delivery.subscription, sub)
        self.assertEqual(delivery.status, "Pending")
        self.assertEqual(delivery.rate, Decimal("60"))


class InvoiceAndPaymentTests(APITestCase):
    def setUp(self):
        self.customer = Customer.objects.create(dairy=test_dairy(), name="Ramesh", opening_balance=Decimal("100"))
        self.milk = Product.objects.create(dairy=test_dairy(), name="Cow milk", sale_rate=Decimal("60"))

    def deliver(self, day, qty="2", status="Delivered", rate=None):
        return Delivery.objects.create(dairy=test_dairy(), 
            customer=self.customer, product=self.milk, date=date(2026, 11, day),
            quantity=Decimal(qty), planned_quantity=Decimal(qty), status=status,
            rate=Decimal(rate) if rate else self.milk.sale_rate,
        )

    def test_invoice_bills_only_delivered_and_keeps_old_rate(self):
        self.deliver(1)
        self.deliver(2, status="Skipped")
        self.deliver(3, status="Customer absent")
        self.deliver(4, qty="1", status="Extra")
        self.milk.sale_rate = Decimal("70")  # later price change must not affect old deliveries
        self.milk.save()

        invoice = billing.create_invoice(self.customer, date(2026, 11, 1), date(2026, 11, 30),
                                         invoice_date=date(2026, 12, 1))

        self.assertEqual(invoice.subtotal, Decimal("180.00"))  # (2 + 1) x 60
        self.assertEqual(invoice.previous_balance, Decimal("100.00"))
        self.assertEqual(invoice.net_payable, Decimal("280.00"))
        self.assertEqual(invoice.number, "INV-202612-0001")
        self.assertEqual(invoice.items.count(), 2)  # regular + extra lines
        self.assertEqual(billing.customer_balance(self.customer), Decimal("280.00"))

    def test_same_deliveries_cannot_be_billed_twice(self):
        self.deliver(1)
        billing.create_invoice(self.customer, date(2026, 11, 1), date(2026, 11, 30))
        with self.assertRaises(billing.BillingError):
            billing.create_invoice(self.customer, date(2026, 11, 1), date(2026, 11, 30))

    def test_void_invoice_reverses_ledger_and_frees_deliveries(self):
        self.deliver(1)
        invoice = billing.create_invoice(self.customer, date(2026, 11, 1), date(2026, 11, 30))
        with self.assertRaises(billing.BillingError):
            billing.void_invoice(invoice, "")
        billing.void_invoice(invoice, "Wrong quantity")

        self.assertEqual(Invoice.objects.get().status, "void")
        self.assertEqual(billing.customer_balance(self.customer), Decimal("100.00"))
        self.assertIsNone(Delivery.objects.get().invoice)
        self.assertEqual(LedgerEntry.objects.count(), 2)  # nothing deleted

    def test_partial_advance_and_reversed_payments(self):
        self.deliver(1)
        self.deliver(2)
        invoice = billing.create_invoice(self.customer, date(2026, 11, 1), date(2026, 11, 30))  # 240

        part, _ = billing.record_payment(self.customer, "200", "cash")
        self.assertEqual(billing.invoice_paid(invoice), Decimal("200.00"))
        extra, _ = billing.record_payment(self.customer, "100", "upi", reference="UPI123")
        self.assertEqual(billing.invoice_paid(invoice), Decimal("240.00"))
        self.assertEqual(billing.unallocated_advance(self.customer), Decimal("60.00"))
        self.assertEqual(billing.customer_balance(self.customer), Decimal("40.00"))  # 100 + 240 - 300

        with self.assertRaises(billing.BillingError):
            billing.record_payment(self.customer, "100", "upi", reference="UPI123")

        billing.reverse_payment(extra, "Cheque bounced")
        self.assertEqual(Payment.objects.get(pk=extra.pk).status, "reversed")
        self.assertEqual(billing.invoice_paid(invoice), Decimal("200.00"))
        self.assertEqual(billing.customer_balance(self.customer), Decimal("140.00"))

    def test_idempotency_key_prevents_double_posting(self):
        first, created = billing.record_payment(self.customer, "50", "online", idempotency_key="gw-1")
        second, created_again = billing.record_payment(self.customer, "50", "online", idempotency_key="gw-1")

        self.assertTrue(created)
        self.assertFalse(created_again)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(Payment.objects.count(), 1)

    def test_advance_paid_before_bill_is_applied_to_new_bill(self):
        billing.record_payment(self.customer, "500", "cash")
        self.deliver(1)
        invoice = billing.create_invoice(self.customer, date(2026, 11, 1), date(2026, 11, 30))
        self.assertEqual(billing.invoice_paid(invoice), Decimal("120.00"))


class BillingApiTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(owner())
        self.customer = Customer.objects.create(dairy=test_dairy(), name="Ramesh", phone="9876543210")
        self.milk = Product.objects.create(dairy=test_dairy(), name="Cow milk", sale_rate=Decimal("60"))

    def test_full_flow_through_api(self):
        sub = self.client.post("/api/subscriptions/", {
            "customer": self.customer.id, "product": self.milk.id, "quantity": "1.5",
            "schedule": "daily", "start_date": "2026-11-01"}, format="json")
        self.assertEqual(sub.status_code, 201, sub.data)

        gen = self.client.post("/api/deliveries/generate/", {"date": "2026-11-05"}, format="json")
        self.assertEqual(gen.data["created"], 1)
        delivery_id = self.client.get("/api/deliveries/?date=2026-11-05").data[0]["id"]
        self.client.post("/api/deliveries/bulk-status/", {"ids": [delivery_id], "status": "Delivered"}, format="json")

        bill = self.client.post("/api/invoices/generate/", {
            "period_start": "2026-11-01", "period_end": "2026-11-30"}, format="json")
        self.assertEqual(bill.status_code, 201, bill.data)
        self.assertEqual(bill.data["created"][0]["subtotal"], "90.00")

        locked = self.client.patch(f"/api/deliveries/{delivery_id}/", {"quantity": "5"}, format="json")
        self.assertEqual(locked.status_code, 400)

        pay = self.client.post("/api/payments/", {
            "customer": self.customer.id, "amount": "90", "method": "upi"},
            format="json", HTTP_IDEMPOTENCY_KEY="abc")
        repeat = self.client.post("/api/payments/", {
            "customer": self.customer.id, "amount": "90", "method": "upi"},
            format="json", HTTP_IDEMPOTENCY_KEY="abc")
        self.assertEqual((pay.status_code, repeat.status_code), (201, 200))

        ledger = self.client.get(f"/api/customers/{self.customer.id}/ledger/").data
        self.assertEqual(ledger["balance"], "0.00")
        self.assertEqual([r["entry_type"] for r in ledger["rows"]], ["opening", "invoice", "payment"])

    def test_pause_removes_pending_deliveries(self):
        sub = Subscription.objects.create(dairy=test_dairy(), customer=self.customer, product=self.milk,
                                          quantity=1, start_date=date(2026, 11, 1))
        billing.generate_deliveries(date(2026, 11, 10), test_dairy())
        response = self.client.post(f"/api/subscriptions/{sub.id}/pause/", {
            "from_date": "2026-11-10", "to_date": "2026-11-12"}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertFalse(Delivery.objects.exists())

    def test_customer_cannot_see_other_bills(self):
        user = User.objects.create_user(username="9876543210", password="x")
        UserProfile.objects.create(dairy=test_dairy(), user=user, phone="9876543210", role="customer", customer=self.customer)
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get("/api/invoices/").status_code, 403)
        self.assertEqual(self.client.get("/api/me/").status_code, 200)
