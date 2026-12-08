from decimal import Decimal

from rest_framework.test import APITestCase

from .models import Product
from .test_finance import account
from .test_utils import test_dairy


class BranchStockTests(APITestCase):
    def test_transfer_keeps_total_blocks_overdraw_and_reverses(self):
        dairy = test_dairy()
        product = Product.objects.create(dairy=dairy, name="Ghee", unit="kg", opening_stock=Decimal("10"))
        self.client.force_authenticate(account("9000000001", "owner"))
        branch = self.client.post("/api/stock-locations/", {"name": "City shop"}, format="json").data["id"]
        self.assertEqual(self.client.post("/api/stock-locations/", {"name": "main"}, format="json").status_code, 400)

        def send(quantity, **extra):
            return self.client.post("/api/stock-transfers/",
                                    {"product": product.id, "quantity": quantity, **extra}, format="json")

        self.assertEqual(send("11", to_location=branch).status_code, 400)
        self.assertEqual(send("4").status_code, 400)  # same place
        made = send("4", to_location=branch)
        self.assertEqual(made.status_code, 201, made.data)

        def row():
            return self.client.get("/api/reports/location-stock/").data["rows"][0]

        self.assertEqual((Decimal(row()["main"]), Decimal(row()["total"])), (6, 10))
        self.assertEqual(Decimal(row()["branches"][str(branch)]), 4)
        url = f"/api/stock-transfers/{made.data['id']}/reverse/"
        self.assertEqual(self.client.post(url).status_code, 400)
        self.assertEqual(self.client.post(url, {"reason": "Wrong"}).data["status"], "reversed")
        self.assertEqual(Decimal(row()["main"]), 10)
        self.client.force_authenticate(account("9000000098", "owner", test_dairy("other")))
        self.assertEqual(send("1", to_location=branch).status_code, 400)
