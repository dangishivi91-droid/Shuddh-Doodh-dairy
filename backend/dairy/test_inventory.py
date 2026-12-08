from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from . import inventory
from .models import (
    CollectionRecord, Customer, Delivery, Product, RateRule, StockMovement, UserProfile, Vendor,
)
from .test_utils import test_dairy

TODAY = date.today()


def account(phone, role, dairy=None):
    user = User.objects.create_user(username=phone, password="x")
    UserProfile.objects.create(user=user, dairy=dairy or test_dairy(), phone=phone, role=role)
    return user


class InventoryTests(APITestCase):
    def setUp(self):
        self.dairy = test_dairy()
        self.vendor = Vendor.objects.create(dairy=self.dairy, name="Gopal")
        RateRule.objects.create(dairy=self.dairy, name="Base", method="fixed", fixed_rate=Decimal("40"),
                                effective_from=TODAY - timedelta(days=60))
        self.owner = account("9000000001", "owner")
        self.accountant = account("9000000002", "accountant")
        self.operator = account("9000000003", "collection")
        self.driver = account("9000000004", "delivery")
        self.customer = Customer.objects.create(dairy=self.dairy, name="Ramesh")
        self.paneer = Product.objects.create(dairy=self.dairy, name="Paneer", unit="kg", sale_rate=Decimal("400"))
        self.packet = Product.objects.create(dairy=self.dairy, name="Milk packet", unit="L",
                                             opening_stock=Decimal("50"), sale_rate=Decimal("60"))

    def collect(self, **kw):
        data = {"vendor": self.vendor.id, "date": TODAY.isoformat(), "shift": "Morning", "milk_type": "Cow milk",
                "quantity": "100", "fat": "4", "snf": "8.5", "temperature": "4"}
        data.update(kw)
        self.client.force_authenticate(self.operator)
        return self.client.post("/api/collections/", data, format="json")

    def raw(self):
        return Product.objects.get(dairy=self.dairy, raw_milk_type="Cow milk")

    def test_collection_adds_raw_milk_and_corrections_adjust(self):
        record_id = self.collect().data["id"]
        self.assertEqual(inventory.stock_on_hand(self.raw()), Decimal("100"))
        self.client.patch(f"/api/collections/{record_id}/", {"quantity": "90", "correction_reason": "Meter"}, format="json")
        self.assertEqual(inventory.stock_on_hand(self.raw()), Decimal("90"))
        self.client.patch(f"/api/collections/{record_id}/", {"result": "Rejected", "correction_reason": "Sour"}, format="json")
        self.assertEqual(inventory.stock_on_hand(self.raw()), Decimal("0"))
        self.client.patch(f"/api/collections/{record_id}/", {"result": "Passed", "correction_reason": "Retest"}, format="json")
        self.assertEqual(inventory.stock_on_hand(self.raw()), Decimal("90"))
        self.client.force_authenticate(self.owner)
        gone = self.client.delete(f"/api/collections/{record_id}/", {"reason": "Duplicate"}, format="json")
        self.assertIn(gone.status_code, (200, 204), getattr(gone, "data", None))
        self.assertEqual(inventory.stock_on_hand(self.raw()), Decimal("0"))

    def test_rejected_collection_adds_no_stock(self):
        self.collect(result="Rejected")
        self.assertFalse(StockMovement.objects.filter(dairy=self.dairy).exists())

    def test_delivery_status_moves_stock_both_ways(self):
        d = Delivery.objects.create(dairy=self.dairy, customer=self.customer, product=self.packet, date=TODAY,
                                    quantity=Decimal("2"), planned_quantity=Decimal("2"), status="Pending")
        self.client.force_authenticate(self.driver)
        self.client.patch(f"/api/deliveries/{d.id}/", {"status": "Delivered"}, format="json")
        self.assertEqual(inventory.stock_on_hand(self.packet), Decimal("48"))
        self.client.patch(f"/api/deliveries/{d.id}/", {"quantity": "3"}, format="json")
        self.assertEqual(inventory.stock_on_hand(self.packet), Decimal("47"))
        self.client.patch(f"/api/deliveries/{d.id}/", {"status": "Customer absent"}, format="json")
        self.assertEqual(inventory.stock_on_hand(self.packet), Decimal("50"))
        r = self.client.post("/api/deliveries/bulk-status/", {"ids": [d.id], "status": "Delivered"}, format="json")
        self.assertEqual(r.data["updated"], 1)
        self.assertEqual(inventory.stock_on_hand(self.packet), Decimal("47"))

    def test_production_batch_consumes_milk_and_records_yield(self):
        self.collect()
        self.client.force_authenticate(self.owner)
        too_much = self.client.post("/api/production-batches/", {
            "input_product": self.raw().id, "input_quantity": "500",
            "output_product": self.paneer.id, "output_quantity": "80"}, format="json")
        self.assertEqual(too_much.status_code, 400)
        r = self.client.post("/api/production-batches/", {
            "input_product": self.raw().id, "input_quantity": "60", "output_product": self.paneer.id,
            "output_quantity": "12", "wastage_quantity": "0.5"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["yield_ratio"], "0.2000")
        self.assertTrue(r.data["batch_no"].startswith("B"))
        self.assertEqual(inventory.stock_on_hand(self.raw()), Decimal("40"))
        self.assertEqual(inventory.stock_on_hand(self.paneer), Decimal("11.5"))
        self.client.force_authenticate(self.accountant)
        self.assertEqual(self.client.post("/api/production-batches/", {}, format="json").status_code, 403)

    def test_stock_count_needs_owner_approval(self):
        self.client.force_authenticate(self.accountant)
        r = self.client.post("/api/stock-counts/", {"product": self.packet.id, "counted_quantity": "46"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["variance"], "-4.00")
        self.assertEqual(self.client.post(f"/api/stock-counts/{r.data['id']}/approve/").status_code, 403)
        self.client.force_authenticate(self.owner)
        no_reason = self.client.post(f"/api/stock-counts/{r.data['id']}/approve/")
        self.assertEqual(no_reason.status_code, 400)
        ok = self.client.post(f"/api/stock-counts/{r.data['id']}/approve/", {"reason": "Leak"}, format="json")
        self.assertEqual(ok.data["status"], "approved")
        self.assertEqual(inventory.stock_on_hand(self.packet), Decimal("46"))
        again = self.client.post(f"/api/stock-counts/{r.data['id']}/approve/")
        self.assertEqual(again.status_code, 400)

    def test_manual_movements_append_only_and_cannot_go_negative(self):
        self.client.force_authenticate(self.owner)
        r = self.client.post("/api/stock-movements/", {"product": self.packet.id, "movement_type": "Wastage",
                                                     "quantity": "60", "date": TODAY.isoformat()}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/api/stock-movements/", {"product": self.packet.id, "movement_type": "Wastage",
                                                     "quantity": "5", "date": TODAY.isoformat()}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["source"], "manual")
        self.assertEqual(self.client.delete(f"/api/stock-movements/{r.data['id']}/").status_code, 405)

    def test_stock_summary_report(self):
        self.collect()
        self.client.force_authenticate(self.accountant)
        r = self.client.get(f"/api/reports/stock-summary/?from={TODAY}&to={TODAY}")
        self.assertEqual(r.status_code, 200)
        rows = {row["product"]: row for row in r.data["rows"]}
        self.assertEqual(rows["Raw Cow milk"]["purchase"], "100.00")
        self.assertEqual(rows["Milk packet"]["opening"], "50.00")
        self.assertEqual(rows["Milk packet"]["closing"], "50.00")
