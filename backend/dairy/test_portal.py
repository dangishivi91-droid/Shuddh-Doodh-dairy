from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from . import billing
from .models import (
    Customer, Delivery, PriceRule, Product, Subscription, UserProfile, Vendor,
)
from .test_utils import test_dairy

TODAY = date.today()
SOON = TODAY + timedelta(days=3)


def account(phone, role, dairy=None, **links):
    user = User.objects.create_user(username=phone, password="x")
    UserProfile.objects.create(user=user, dairy=dairy or test_dairy(), phone=phone, role=role, **links)
    return user


class PortalTests(APITestCase):
    def setUp(self):
        self.dairy = test_dairy()
        self.product = Product.objects.create(dairy=self.dairy, name="Milk", unit="L", sale_rate=Decimal("60"))
        self.customer = Customer.objects.create(dairy=self.dairy, name="Ramesh", route="R1", area="Civil lines")
        self.other = Customer.objects.create(dairy=self.dairy, name="Sita")
        self.sub = Subscription.objects.create(dairy=self.dairy, customer=self.customer, product=self.product,
                                               quantity=Decimal("2"), start_date=TODAY - timedelta(days=10))
        self.owner = account("9000000001", "owner")
        self.buyer = account("9000000005", "customer", customer=self.customer)

    def ask(self, **data):
        self.client.force_authenticate(self.buyer)
        return self.client.post("/api/me/requests/", data, format="json")

    def decide(self, pk, approve=True, response=""):
        self.client.force_authenticate(self.owner)
        return self.client.post(f"/api/service-requests/{pk}/decide/",
                                {"approve": approve, "response": response}, format="json")

    def test_nothing_changes_until_approved(self):
        r = self.ask(kind="quantity", subscription=self.sub.id, quantity="3", from_date=SOON.isoformat())
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Subscription.objects.count(), 1)
        self.assertEqual(self.client.post(f"/api/service-requests/{r.data['id']}/decide/",
                                          {"approve": True}, format="json").status_code, 403)
        self.assertEqual(self.decide(r.data["id"]).status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.end_date, SOON - timedelta(days=1))
        new = Subscription.objects.exclude(pk=self.sub.pk).get()
        self.assertEqual((new.quantity, new.start_date), (Decimal("3"), SOON))
        self.assertEqual(self.decide(r.data["id"]).status_code, 400)

    def test_cut_off_and_other_customers_subscription_refused(self):
        late = self.ask(kind="pause", subscription=self.sub.id, from_date=TODAY.isoformat(), to_date=SOON.isoformat())
        self.assertEqual(late.status_code, 400)
        theirs = Subscription.objects.create(dairy=self.dairy, customer=self.other, product=self.product,
                                             quantity=1, start_date=TODAY)
        r = self.ask(kind="pause", subscription=theirs.id, from_date=SOON.isoformat(), to_date=SOON.isoformat())
        self.assertEqual(r.status_code, 400)

    def test_pause_and_extra_apply_to_delivery_sheet(self):
        billing.generate_deliveries(SOON, self.dairy)
        pause = self.ask(kind="pause", subscription=self.sub.id, from_date=SOON.isoformat(), to_date=SOON.isoformat())
        self.decide(pause.data["id"])
        self.assertFalse(Delivery.objects.filter(subscription=self.sub, date=SOON).exists())
        extra = self.ask(kind="extra", product=self.product.id, quantity="1", from_date=SOON.isoformat())
        self.decide(extra.data["id"])
        self.assertEqual(Delivery.objects.get(date=SOON).quantity, Decimal("1"))

    def test_rejecting_needs_a_reason(self):
        r = self.ask(kind="complaint", message="Late delivery")
        self.assertEqual(self.decide(r.data["id"], False).status_code, 400)
        self.assertEqual(self.decide(r.data["id"], False, "Checked with staff").data["status"], "rejected")

    def test_most_specific_price_wins_and_dates_apply(self):
        base = dict(dairy=self.dairy, product=self.product, effective_from=TODAY - timedelta(days=5))
        PriceRule.objects.create(**base, area="civil lines", rate=Decimal("58"))
        PriceRule.objects.create(**base, route="R1", rate=Decimal("57"))
        PriceRule.objects.create(dairy=self.dairy, product=self.product, customer=self.customer,
                                 rate=Decimal("55"), effective_from=SOON)
        self.assertEqual(billing.price_for(self.product, self.customer, TODAY), Decimal("57"))
        self.assertEqual(billing.price_for(self.product, self.customer, SOON), Decimal("55"))
        self.assertEqual(billing.price_for(self.product, self.other, TODAY), Decimal("60"))
        billing.generate_deliveries(SOON, self.dairy)
        self.assertEqual(Delivery.objects.get(date=SOON).rate, Decimal("55"))

    def test_vendor_sees_only_own_supply(self):
        vendor = Vendor.objects.create(dairy=self.dairy, name="Gopal", phone="9111111111")
        self.client.force_authenticate(self.owner)
        made = self.client.post(f"/api/vendors/{vendor.id}/portal-login/", {"password": "Milk@Vendor9"}, format="json")
        self.assertEqual(made.status_code, 201, made.data)
        user = User.objects.get(username="9111111111")
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get("/api/me/supply/").data["statement"]["vendor"], "Gopal")
        self.assertEqual(self.client.get("/api/vendors/").status_code, 403)
        self.client.force_authenticate(self.buyer)
        self.assertEqual(self.client.get("/api/me/supply/").status_code, 404)

    def test_owner_of_other_dairy_cannot_make_login(self):
        vendor = Vendor.objects.create(dairy=self.dairy, name="Gopal", phone="9111111111")
        self.client.force_authenticate(account("9000000077", "owner", test_dairy("other")))
        r = self.client.post(f"/api/vendors/{vendor.id}/portal-login/", {"password": "Milk@Vendor9"}, format="json")
        self.assertEqual(r.status_code, 404)
