from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from . import procurement
from .models import CollectionRecord, RateRule, UserProfile, Vendor, VendorLedgerEntry
from .test_utils import test_dairy

TODAY = date.today()


def account(phone, role):
    user = User.objects.create_user(username=phone, password="x")
    UserProfile.objects.create(user=user, dairy=test_dairy(), phone=phone, role=role)
    return user


class RateRuleTests(APITestCase):
    def setUp(self):
        self.dairy = test_dairy()
        self.vendor = Vendor.objects.create(dairy=self.dairy, name="Gopal")
        self.other = Vendor.objects.create(dairy=self.dairy, name="Hari")

    def rule(self, **kw):
        data = dict(dairy=self.dairy, name="Rule", method="fixed", fixed_rate=Decimal("40"),
                    effective_from=TODAY - timedelta(days=30))
        data.update(kw)
        return RateRule.objects.create(**data)

    def test_most_specific_and_newest_rule_wins(self):
        self.rule(name="Global")
        self.rule(name="Cow", milk_type="Cow milk", fixed_rate=Decimal("42"))
        self.rule(name="Gopal cow", vendor=self.vendor, milk_type="Cow milk", fixed_rate=Decimal("45"))
        self.rule(name="Future", vendor=self.vendor, milk_type="Cow milk", effective_from=TODAY + timedelta(days=5))

        self.assertEqual(procurement.find_rule(self.dairy, self.vendor, "Cow milk", TODAY).name, "Gopal cow")
        self.assertEqual(procurement.find_rule(self.dairy, self.other, "Cow milk", TODAY).name, "Cow")
        self.assertEqual(procurement.find_rule(self.dairy, self.other, "Buffalo milk", TODAY).name, "Global")

    def test_formulas_slabs_deductions_and_bonus(self):
        fat_snf = self.rule(method="fat_snf", fat_rate=Decimal("6"), snf_rate=Decimal("2"),
                            min_fat=Decimal("3.5"), min_snf=Decimal("8"),
                            deduction_per_litre=Decimal("1"), bonus_per_litre=Decimal("0.5"))
        good = procurement.quote(self.dairy, self.vendor, "Cow milk", TODAY, "10", "4", "8.5")
        self.assertEqual(good["rate"], Decimal("41.00"))  # 4*6 + 8.5*2
        self.assertEqual((good["gross"], good["bonus"], good["net"]), (Decimal("410.00"), Decimal("5.00"), Decimal("415.00")))
        low = procurement.quote(self.dairy, self.vendor, "Cow milk", TODAY, "10", "3", "8.5")
        self.assertEqual((low["deduction"], low["bonus"]), (Decimal("10.00"), Decimal("0")))
        rejected = procurement.quote(self.dairy, self.vendor, "Cow milk", TODAY, "10", "4", "8.5", result="Rejected")
        self.assertEqual(rejected["net"], Decimal("0.00"))

        fat_snf.is_active = False
        fat_snf.save()
        self.rule(method="slab", slabs=[
            {"fat_min": 3, "fat_max": 3.9, "snf_min": 8, "rate": 36},
            {"fat_min": 4, "fat_max": 10, "snf_min": 8, "rate": 44},
        ])
        self.assertEqual(procurement.quote(self.dairy, self.vendor, "x", TODAY, "1", "4.2", "8.4")["rate"], Decimal("44.00"))
        self.assertEqual(procurement.quote(self.dairy, self.vendor, "x", TODAY, "1", "3.2", "8.4")["rate"], Decimal("36.00"))


class CollectionApiTests(APITestCase):
    def setUp(self):
        self.dairy = test_dairy()
        self.vendor = Vendor.objects.create(dairy=self.dairy, name="Gopal")
        RateRule.objects.create(dairy=self.dairy, name="Base", method="fixed", fixed_rate=Decimal("40"),
                                effective_from=TODAY - timedelta(days=60))
        self.operator = account("9000000003", "collection")
        self.owner = account("9000000001", "owner")
        self.accountant = account("9000000002", "accountant")

    def post(self, **kw):
        data = {"vendor": self.vendor.id, "date": TODAY.isoformat(), "shift": "Morning",
                "milk_type": "Cow milk", "quantity": "10", "fat": "4", "snf": "8.5", "temperature": "4"}
        data.update(kw)
        return self.client.post("/api/collections/", data, format="json")

    def test_rate_applied_automatically_and_ledger_posted(self):
        self.client.force_authenticate(self.operator)
        response = self.post(rate_per_litre="99")  # operator cannot override when a rule exists
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["net_amount"], "400.00")
        self.assertEqual(response.data["rate_rule_name"], "Base")
        self.assertEqual(procurement.vendor_balance(self.vendor), Decimal("400.00"))

    def test_rate_change_never_recalculates_old_collections(self):
        self.client.force_authenticate(self.operator)
        self.post()
        RateRule.objects.update(fixed_rate=Decimal("50"))
        self.assertEqual(CollectionRecord.objects.get().net_amount, Decimal("400.00"))

    def test_correction_needs_reason_and_posts_difference(self):
        self.client.force_authenticate(self.operator)
        record_id = self.post().data["id"]
        no_reason = self.client.patch(f"/api/collections/{record_id}/", {"quantity": "12"}, format="json")
        self.assertEqual(no_reason.status_code, 400)
        fixed = self.client.patch(f"/api/collections/{record_id}/", {"quantity": "12", "correction_reason": "Wrong reading"}, format="json")
        self.assertEqual(fixed.status_code, 200, fixed.data)
        self.assertEqual(procurement.vendor_balance(self.vendor), Decimal("480.00"))
        self.assertEqual(VendorLedgerEntry.objects.count(), 2)

    def test_backdated_entry_needs_owner(self):
        old = (TODAY - timedelta(days=5)).isoformat()
        self.client.force_authenticate(self.operator)
        self.assertEqual(self.post(date=old).status_code, 400)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.post(date=old).status_code, 201)

    def test_owner_can_override_rate(self):
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.post(rate_per_litre="45").data["net_amount"], "450.00")

    def test_vendor_payment_partial_advance_and_statement(self):
        self.client.force_authenticate(self.operator)
        self.post()
        self.client.force_authenticate(self.accountant)
        paid = self.client.post("/api/vendor-payments/", {"vendor": self.vendor.id, "amount": "300", "method": "upi", "reference": "U1"}, format="json")
        self.assertEqual(paid.status_code, 201, paid.data)
        dup = self.client.post("/api/vendor-payments/", {"vendor": self.vendor.id, "amount": "300", "method": "upi", "reference": "U1"}, format="json")
        self.assertEqual(dup.status_code, 400)
        self.client.post("/api/vendor-payments/", {"vendor": self.vendor.id, "amount": "200", "kind": "advance"}, format="json")
        self.assertEqual(procurement.vendor_balance(self.vendor), Decimal("-100.00"))  # vendor holds advance

        rev = self.client.post(f"/api/vendor-payments/{paid.data['id']}/reverse/", {"reason": "Failed transfer"}, format="json")
        self.assertEqual(rev.status_code, 200)
        self.assertEqual(procurement.vendor_balance(self.vendor), Decimal("200.00"))

        st = self.client.get(f"/api/vendors/{self.vendor.id}/statement/?from={TODAY}&to={TODAY}").data
        self.assertEqual(st["summary"]["quantity"], "10.00")
        self.assertEqual(st["closing"], "200.00")

    def test_operator_cannot_see_bank_details_or_pay(self):
        self.vendor.upi_id = "gopal@upi"
        self.vendor.save()
        self.client.force_authenticate(self.operator)
        self.assertNotIn("upi_id", self.client.get("/api/vendors/").data[0])
        self.assertEqual(self.client.post("/api/vendor-payments/", {"vendor": self.vendor.id, "amount": "1"}).status_code, 403)

    def test_delete_needs_owner_and_reason(self):
        self.client.force_authenticate(self.operator)
        record_id = self.post().data["id"]
        self.assertEqual(self.client.delete(f"/api/collections/{record_id}/").status_code, 403)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.delete(f"/api/collections/{record_id}/").status_code, 400)
        self.assertEqual(self.client.delete(f"/api/collections/{record_id}/?reason=duplicate").status_code, 204)
        self.assertEqual(procurement.vendor_balance(self.vendor), Decimal("0.00"))
