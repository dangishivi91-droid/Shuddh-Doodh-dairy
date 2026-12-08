import shutil
import tempfile
from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Customer, Delivery, Expense, ExpenseCategory, Product, UserProfile
from .test_utils import test_dairy

TODAY = date.today()
MEDIA = tempfile.mkdtemp()


def account(phone, role, dairy=None):
    user = User.objects.create_user(username=phone, password="x")
    UserProfile.objects.create(user=user, dairy=dairy or test_dairy(), phone=phone, role=role)
    return user


@override_settings(MEDIA_ROOT=MEDIA)
class FinanceTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.dairy = test_dairy()
        self.owner = account("9000000001", "owner")
        self.accountant = account("9000000002", "accountant")
        self.driver = account("9000000004", "delivery")
        self.category = ExpenseCategory.objects.create(dairy=self.dairy, name="Fuel")
        self.customer = Customer.objects.create(dairy=self.dairy, name="Ramesh")
        self.product = Product.objects.create(dairy=self.dairy, name="Milk", unit="L",
                                              opening_stock=Decimal("100"), sale_rate=Decimal("60"))

    def spend(self, amount="200", **extra):
        data = {"date": TODAY.isoformat(), "category": self.category.id, "amount": amount, "method": "cash"}
        data.update(extra)
        return self.client.post("/api/expenses/", data, format="multipart")

    def test_expense_attachment_is_checked_and_private(self):
        self.client.force_authenticate(self.accountant)
        fake = SimpleUploadedFile("bill.pdf", b"<script>alert(1)</script>")
        self.assertEqual(self.spend(attachment=fake).status_code, 400)
        good = self.spend(attachment=SimpleUploadedFile("my bill.pdf", b"%PDF-1.4 test"))
        self.assertEqual(good.status_code, 201, good.data)
        self.assertNotIn("my bill", Expense.objects.get().attachment.name)
        url = f"/api/expenses/{good.data['id']}/attachment/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        b"".join(response.streaming_content)
        self.client.force_authenticate(account("9000000099", "owner", test_dairy("other")))
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_expense_is_voided_not_deleted_and_roles_enforced(self):
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.spend().status_code, 403)
        self.client.force_authenticate(self.accountant)
        pk = self.spend().data["id"]
        self.assertEqual(self.client.delete(f"/api/expenses/{pk}/").status_code, 405)
        self.assertEqual(self.client.post(f"/api/expenses/{pk}/void/").status_code, 400)
        self.assertEqual(self.client.post(f"/api/expenses/{pk}/void/", {"reason": "Twice"}).data["status"], "void")

    def test_overview_keeps_margin_and_cash_apart(self):
        Delivery.objects.create(dairy=self.dairy, customer=self.customer, product=self.product, date=TODAY,
                                quantity=Decimal("10"), rate=Decimal("60"), status="Delivered")
        self.client.force_authenticate(self.owner)
        self.spend()
        self.client.put("/api/accounts/", {"cash": "1000"}, format="json")
        self.client.post("/api/payments/", {"customer": self.customer.id, "amount": "100", "method": "cash"},
                         format="json")
        r = self.client.get(f"/api/reports/finance/?from={TODAY}&to={TODAY}").data
        self.assertEqual((r["sales"], r["expenses"], r["operating_margin"]), ("600.00", "200.00", "400.00"))
        self.assertEqual((r["cash_in"], r["cash_out"], r["net_cash_flow"]), ("100.00", "200.00", "-100.00"))
        self.assertEqual(r["balances"]["cash"], "900.00")
        series = self.client.get(f"/api/reports/series/?from={TODAY - timedelta(days=2)}&to={TODAY}").data["days"]
        self.assertEqual(len(series), 3)
        self.assertEqual(series[-1]["sales"], "600.00")

    def test_daily_closing_needs_reason_for_difference_and_tracks_later_changes(self):
        self.client.force_authenticate(self.accountant)
        self.spend()
        body = {"date": TODAY.isoformat(), "counted": {"cash": "-150"}}
        self.assertEqual(self.client.post("/api/daily-closing/", body, format="json").status_code, 400)
        body["notes"] = "Change given from pocket"
        closed = self.client.post("/api/daily-closing/", body, format="json")
        self.assertEqual(closed.status_code, 201, closed.data)
        self.assertEqual(closed.data["snapshot"]["money_variance"], {"cash": "50.00"})
        self.assertEqual(self.client.post("/api/daily-closing/", body, format="json").status_code, 403)
        self.spend("30")
        view = self.client.get(f"/api/daily-closing/?date={TODAY}").data
        self.assertTrue(any("expenses (cash)" in c for c in view["closing"]["changes_after_close"]))
        self.client.force_authenticate(self.owner)
        again = self.client.post("/api/daily-closing/", {**body, "counted": {}}, format="json")
        self.assertEqual(again.data["revision"], 2)

    def test_every_report_runs_and_totals_match(self):
        Delivery.objects.create(dairy=self.dairy, customer=self.customer, product=self.product, date=TODAY,
                                quantity=Decimal("10"), rate=Decimal("60"), status="Delivered", route="R1")
        self.client.force_authenticate(self.accountant)
        self.spend()
        keys = [r["key"] for r in self.client.get("/api/reports/list/").data]
        self.assertGreater(len(keys), 15)
        for key in keys:
            response = self.client.get(f"/api/reports/run/{key}/?from={TODAY}&to={TODAY}")
            self.assertEqual(response.status_code, 200, key)
        sales = self.client.get(f"/api/reports/run/product-sales/?from={TODAY}&to={TODAY}").data
        self.assertEqual(sales["totals"]["value"], "600.00")
        self.assertEqual(self.client.get("/api/reports/run/nothing/").status_code, 404)
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.client.get("/api/reports/run/expenses/").status_code, 403)
