from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import override_settings
from rest_framework.test import APITestCase

from django.contrib.auth.models import User
from django.core.cache import cache

from .test_utils import test_dairy
from .models import CollectionRecord, Customer, Delivery, Product, UserProfile, Vendor


ISSUER = "https://dairy-test.clerk.accounts.dev"
JWKS_URL = f"{ISSUER}/.well-known/jwks.json"


@override_settings(
    CLERK_ISSUER=ISSUER,
    CLERK_JWKS_URL=JWKS_URL,
    CLERK_ALLOWED_USER_IDS={"user_farm_owner"},
)
class APIAuthenticationTests(APITestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.public_key = cls.private_key.public_key()

    def setUp(self):
        test_dairy()
        jwks_patch = patch("dairy.authentication._clerk_jwks_client")
        self.mock_jwks = jwks_patch.start()
        self.addCleanup(jwks_patch.stop)
        self.mock_jwks.return_value.get_signing_key_from_jwt.return_value.key = self.public_key

    def create_token(self, user_id="user_farm_owner", **overrides):
        now = datetime.now(timezone.utc)
        claims = {
            "iss": ISSUER,
            "sub": user_id,
            "iat": now,
            "exp": now + timedelta(minutes=5),
        }
        claims.update(overrides)
        return jwt.encode(
            claims,
            self.private_key,
            algorithm="RS256",
            headers={"kid": "clerk-test"},
        )

    def authorize(self, user_id="user_farm_owner", **overrides):
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {self.create_token(user_id, **overrides)}"
        )

    def test_api_home_is_public(self):
        response = self.client.get("/api/")

        self.assertEqual(response.status_code, 200)

    def test_customer_list_requires_login(self):
        response = self.client.get("/api/customers/")

        self.assertEqual(response.status_code, 401)

    def test_clerk_token_can_access_customer_list(self):
        self.authorize()

        response = self.client.get("/api/customers/")

        self.assertEqual(response.status_code, 200)

    def test_clerk_user_not_on_allowlist_is_denied(self):
        self.authorize("user_not_allowed")

        response = self.client.get("/api/customers/")

        self.assertEqual(response.status_code, 403)

    def test_expired_clerk_token_is_rejected(self):
        self.authorize(exp=datetime.now(timezone.utc) - timedelta(minutes=1))

        response = self.client.get("/api/customers/")

        self.assertEqual(response.status_code, 401)

    def test_authenticated_collection_creation_persists_to_database(self):
        self.authorize()
        vendor = Vendor.objects.create(dairy=test_dairy(), name="Test supplier")

        response = self.client.post(
            "/api/collections/",
            {
                "vendor": vendor.id,
                "date": "2026-12-04",
                "shift": "Morning",
                "milk_type": "Cow milk",
                "quantity": "15.50",
                "fat": "4.20",
                "snf": "8.60",
                "temperature": "4.00",
                "rate_per_litre": "42.00",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(CollectionRecord.objects.count(), 1)
        self.assertEqual(CollectionRecord.objects.get().vendor, vendor)

    def test_cors_rejects_unlisted_origin(self):
        response = self.client.get(
            "/api/",
            HTTP_ORIGIN="https://unlisted.example",
        )

        self.assertNotIn("Access-Control-Allow-Origin", response.headers)



PASSWORD = "Strong#Pass123"


def make_account(phone, role, customer=None):
    user = User.objects.create_user(username=phone, password=PASSWORD, first_name=role.title())
    UserProfile.objects.create(dairy=test_dairy(), user=user, phone=phone, role=role, customer=customer)
    return user


class PhoneLoginTests(APITestCase):
    def setUp(self):
        cache.clear()
        test_dairy()

    def login(self, phone, password=PASSWORD):
        return self.client.post("/api/auth/login/", {"phone": phone, "password": password}, format="json")

    @patch("dairy.otp.verify", return_value=True)
    def test_customer_signup_creates_linked_customer_and_token(self, _verified):
        response = self.client.post("/api/auth/register/", {
            "name": "Sita Devi", "phone": "+91 98765 43211", "password": PASSWORD,
        }, format="json")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["user"]["role"], "customer")
        profile = UserProfile.objects.get(phone="9876543211")
        self.assertEqual(profile.customer.name, "Sita Devi")
        self.assertTrue(response.data["token"])

    @patch("dairy.otp.verify", return_value=True)
    def test_signup_rejects_duplicate_phone_and_weak_password(self, _verified):
        make_account("9876543211", "customer")
        duplicate = self.client.post("/api/auth/register/", {
            "name": "X", "phone": "9876543211", "password": PASSWORD}, format="json")
        weak = self.client.post("/api/auth/register/", {
            "name": "Y", "phone": "9876543212", "password": "123"}, format="json")

        self.assertEqual(duplicate.status_code, 400)
        self.assertEqual(weak.status_code, 400)

    def test_login_needs_correct_password(self):
        make_account("9000000001", "owner")

        self.assertEqual(self.login("9000000001", "wrong-pass").status_code, 401)
        ok = self.login("9000000001")
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data["user"]["role"], "owner")

    def test_login_is_rate_limited(self):
        for _ in range(10):
            self.login("9000000009", "wrong")
        self.assertEqual(self.login("9000000009", "wrong").status_code, 429)

    def test_logout_invalidates_token(self):
        make_account("9000000001", "owner")
        token = self.login("9000000001").data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
        self.client.post("/api/auth/logout/")

        self.assertEqual(self.client.get("/api/customers/").status_code, 401)


class RolePermissionTests(APITestCase):
    def use(self, user):
        self.client.force_authenticate(user)

    def test_customer_cannot_read_staff_data(self):
        self.use(make_account("9876543210", "customer"))

        self.assertEqual(self.client.get("/api/customers/").status_code, 403)
        self.assertEqual(self.client.get("/api/transactions/").status_code, 403)

    def test_collection_operator_can_add_collection_but_not_finance(self):
        self.use(make_account("9000000003", "collection"))
        vendor = Vendor.objects.create(dairy=test_dairy(), name="Supplier")

        created = self.client.post("/api/collections/", {
            "vendor": vendor.id, "date": date.today().isoformat(), "shift": "Morning",
            "milk_type": "Cow milk", "quantity": "10", "fat": "4", "snf": "8.5",
            "temperature": "4"}, format="json")

        self.assertEqual(created.status_code, 201)
        self.assertEqual(self.client.get("/api/transactions/").status_code, 403)
        self.assertEqual(self.client.post("/api/products/", {"name": "New"}).status_code, 403)

    def test_accountant_can_read_customers_but_not_edit_them(self):
        self.use(make_account("9000000002", "accountant"))

        self.assertEqual(self.client.get("/api/customers/").status_code, 200)
        self.assertEqual(self.client.post("/api/customers/", {"name": "X"}).status_code, 403)

    def test_only_owner_or_manager_can_create_staff(self):
        self.use(make_account("9000000002", "accountant"))
        denied = self.client.post("/api/auth/staff/", {
            "name": "New", "phone": "9000000005", "password": PASSWORD, "role": "delivery"})
        self.assertEqual(denied.status_code, 403)

        self.use(make_account("9000000001", "owner"))
        created = self.client.post("/api/auth/staff/", {
            "name": "New", "phone": "9000000005", "password": PASSWORD, "role": "delivery"})
        self.assertEqual(created.status_code, 201)
        self.assertEqual(UserProfile.objects.get(phone="9000000005").role, "delivery")

    def test_customer_sees_only_own_deliveries(self):
        mine = Customer.objects.create(dairy=test_dairy(), name="Ramesh", phone="9876543210")
        other = Customer.objects.create(dairy=test_dairy(), name="Other", phone="9876543299")
        product = Product.objects.create(dairy=test_dairy(), name="Cow milk")
        Delivery.objects.create(dairy=test_dairy(), customer=mine, product=product, date="2026-12-01", quantity=2)
        Delivery.objects.create(dairy=test_dairy(), customer=other, product=product, date="2026-12-01", quantity=5)
        self.use(make_account("9876543210", "customer", customer=mine))

        response = self.client.get("/api/me/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["deliveries"]), 1)
        self.assertEqual(response.data["deliveries"][0]["quantity"], "2.00")


class TenantIsolationTests(APITestCase):
    """One dairy must never see or touch another dairy's data."""

    def setUp(self):
        self.a = test_dairy("dairy-a")
        self.b = test_dairy("dairy-b")
        self.owner_a = User.objects.create_user(username="9100000001", password="x")
        UserProfile.objects.create(user=self.owner_a, dairy=self.a, phone="9100000001", role="owner")
        self.b_customer = Customer.objects.create(dairy=self.b, name="B customer")
        self.b_product = Product.objects.create(dairy=self.b, name="B milk")
        Customer.objects.create(dairy=self.a, name="A customer")
        self.client.force_authenticate(self.owner_a)

    def test_lists_only_show_own_dairy(self):
        names = [c["name"] for c in self.client.get("/api/customers/").data]
        self.assertEqual(names, ["A customer"])

    def test_cannot_open_or_edit_other_dairy_record(self):
        url = f"/api/customers/{self.b_customer.id}/"
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(url, {"name": "hacked"}).status_code, 404)
        self.assertEqual(Customer.objects.get(pk=self.b_customer.id).name, "B customer")

    def test_cannot_link_other_dairy_record(self):
        response = self.client.post("/api/deliveries/", {
            "customer": self.b_customer.id, "product": self.b_product.id,
            "date": "2026-12-01", "quantity": "1"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_new_records_are_stamped_with_own_dairy(self):
        self.client.post("/api/vendors/", {"name": "New supplier"}, format="json")
        self.assertEqual(Vendor.objects.get(name="New supplier").dairy, self.a)

    def test_suspended_dairy_is_blocked(self):
        self.a.is_active = False
        self.a.save()
        response = self.client.get("/api/customers/")
        self.assertEqual(response.status_code, 403)
        self.assertIn("suspended", response.data["detail"])

    @patch("dairy.otp.verify", return_value=True)
    def test_signup_requires_choosing_dairy_when_many(self, _verified):
        self.client.force_authenticate(None)
        missing = self.client.post("/api/auth/register/", {
            "name": "X", "phone": "9876500001", "password": "Strong#Pass123"}, format="json")
        chosen = self.client.post("/api/auth/register/", {
            "name": "X", "phone": "9876500001", "password": "Strong#Pass123", "dairy": "dairy-b"}, format="json")
        self.assertEqual(missing.status_code, 400)
        self.assertEqual(chosen.status_code, 201)
        self.assertEqual(Customer.objects.get(phone="9876500001").dairy, self.b)


class PlatformTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username="9000000000", password="x", is_superuser=True)
        UserProfile.objects.create(user=self.admin, dairy=None, phone="9000000000", role="superadmin")

    def test_super_admin_onboards_dairy_with_owner(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post("/api/platform/dairies/", {
            "name": "Gokul Dairy", "owner_name": "Gokul Owner", "owner_phone": "9200000001",
            "owner_password": "Strong#Pass123"}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        profile = UserProfile.objects.get(phone="9200000001")
        self.assertEqual(profile.role, "owner")
        self.assertEqual(profile.dairy.slug, "gokul-dairy")

    def test_super_admin_has_no_access_to_dairy_data(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get("/api/customers/").status_code, 403)

    def test_owner_cannot_use_platform_api_or_change_plan(self):
        owner = User.objects.create_user(username="9100000001", password="x")
        UserProfile.objects.create(user=owner, dairy=test_dairy(), phone="9100000001", role="owner")
        self.client.force_authenticate(owner)
        self.assertEqual(self.client.get("/api/platform/dairies/").status_code, 403)
        self.client.patch("/api/dairy/", {"plan": "pro", "name": "Renamed"}, format="json")
        dairy = test_dairy()
        dairy.refresh_from_db()
        self.assertEqual((dairy.plan, dairy.name), ("trial", "Renamed"))
