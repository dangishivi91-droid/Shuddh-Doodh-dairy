from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from .models import Customer, Notification, Product, RateRule, UserProfile, Vendor
from .test_utils import test_dairy

TODAY = date.today()


def account(phone, role, **links):
    user = User.objects.create_user(username=phone, password="x")
    UserProfile.objects.create(user=user, dairy=test_dairy(), phone=phone, role=role, **links)
    return user


class NotificationTests(APITestCase):
    def setUp(self):
        self.dairy = test_dairy()
        self.customer = Customer.objects.create(dairy=self.dairy, name="Ramesh")
        self.vendor = Vendor.objects.create(dairy=self.dairy, name="Gopal")
        RateRule.objects.create(dairy=self.dairy, name="Base", method="fixed", fixed_rate=Decimal("40"),
                                effective_from=TODAY - timedelta(days=30))
        self.owner = account("9000000001", "owner")
        self.buyer = account("9000000005", "customer", customer=self.customer)
        self.farmer = account("9000000006", "vendor", vendor=self.vendor)

    def inbox(self, user):
        self.client.force_authenticate(user)
        return self.client.get("/api/notifications/").data

    def test_payment_notifies_only_that_customer(self):
        self.client.force_authenticate(self.owner)
        r = self.client.post("/api/payments/", {"customer": self.customer.id, "amount": "500", "method": "cash"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.inbox(self.buyer)["unread"], 1)
        self.assertEqual(self.inbox(self.farmer)["unread"], 0)

    def test_collection_notifies_vendor_and_can_be_marked_read(self):
        self.client.force_authenticate(self.owner)
        r = self.client.post("/api/collections/", {
            "vendor": self.vendor.id, "date": TODAY.isoformat(), "shift": "Morning", "milk_type": "Cow milk",
            "quantity": "10", "fat": "4", "snf": "8.5", "temperature": "4"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        inbox = self.inbox(self.farmer)
        self.assertIn("Milk received", inbox["results"][0]["title"])
        self.client.post("/api/notifications/read/", {}, format="json")
        self.assertEqual(self.inbox(self.farmer)["unread"], 0)

    def test_cannot_mark_someone_elses_notification(self):
        n = Notification.objects.create(dairy=self.dairy, user=self.buyer, kind="x", title="Private")
        self.client.force_authenticate(self.farmer)
        self.assertEqual(self.client.post("/api/notifications/read/", {"ids": [n.id]}, format="json").data["updated"], 0)
        n.refresh_from_db()
        self.assertFalse(n.is_read)

    def test_low_stock_alerts_owner_once(self):
        product = Product.objects.create(dairy=self.dairy, name="Ghee", unit="kg",
                                         opening_stock=Decimal("10"), reorder_at=Decimal("5"))
        self.client.force_authenticate(self.owner)
        for quantity in ("6", "1"):
            r = self.client.post("/api/stock-movements/", {
                "product": product.id, "movement_type": "Sale", "quantity": quantity, "date": TODAY.isoformat()}, format="json")
            self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Notification.objects.filter(user=self.owner, title="Low stock: Ghee").count(), 1)
