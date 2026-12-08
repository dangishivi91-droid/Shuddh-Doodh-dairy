from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import AuthSession, Customer, OtpCode, UserProfile
from .test_utils import test_dairy

PASSWORD = "Strong#Pass123"
PHONE = "9876500011"


def make(phone, role, dairy=None):
    user = User.objects.create_user(username=phone, password=PASSWORD)
    UserProfile.objects.create(user=user, dairy=dairy or test_dairy(), phone=phone, role=role)
    return user


@override_settings(OTP_BACKEND="console")
class LoginTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.dairy = test_dairy()
        self.sent = []
        sender = patch("dairy.otp.deliver", side_effect=lambda phone, code: self.sent.append(code))
        sender.start()
        self.addCleanup(sender.stop)

    def post(self, path, **data):
        cache.clear()  # per-IP throttle is tested separately
        return self.client.post(f"/api/auth/{path}/", data, format="json")

    def code(self, purpose, phone=PHONE):
        self.assertEqual(self.post("otp/request", phone=phone, purpose=purpose).status_code, 200)
        return self.sent[-1]

    def test_otp_login_works_once_and_hides_unknown_numbers(self):
        make(PHONE, "delivery")
        code = self.code("login")
        self.assertNotIn(code, OtpCode.objects.get().code_hash)
        wrong = "000000" if code != "000000" else "111111"
        self.assertEqual(self.post("otp/login", phone=PHONE, code=wrong).status_code, 401)
        self.assertEqual(self.post("otp/login", phone=PHONE, code=code).status_code, 200)
        self.assertEqual(self.post("otp/login", phone=PHONE, code=code).status_code, 401)
        sent = len(self.sent)
        unknown = self.post("otp/request", phone="9000012345", purpose="login")
        self.assertEqual((unknown.status_code, len(self.sent)), (200, sent))

    def test_code_expires_and_limits_tries_and_requests(self):
        make(PHONE, "delivery")
        code = self.code("login")
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(5):
            self.post("otp/login", phone=PHONE, code=wrong)
        self.assertEqual(self.post("otp/login", phone=PHONE, code=code).status_code, 401)
        code = self.code("login")
        OtpCode.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.post("otp/login", phone=PHONE, code=code).status_code, 401)
        self.code("login")
        self.assertEqual(self.post("otp/request", phone=PHONE, purpose="login").status_code, 429)

    def test_signup_needs_code_and_links_existing_customer(self):
        mine = Customer.objects.create(dairy=self.dairy, name="Old record", phone=PHONE)
        data = {"name": "Sita", "phone": PHONE, "password": PASSWORD}
        self.assertEqual(self.post("register", **data).status_code, 400)
        made = self.post("register", **data, code=self.code("signup"))
        self.assertEqual(made.status_code, 201, made.data)
        self.assertEqual(made.data["user"]["customer_id"], mine.id)

    def test_password_reset_signs_out_every_device(self):
        make(PHONE, "accountant")
        old = self.post("login", phone=PHONE, password=PASSWORD).data["token"]
        done = self.post("password/reset", phone=PHONE, code=self.code("reset"), new_password="Fresh#Pass456")
        self.assertEqual(done.status_code, 200, done.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {old}")
        self.assertEqual(self.client.get("/api/auth/profile/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.post("login", phone=PHONE, password="Fresh#Pass456").status_code, 200)

    def test_sessions_are_per_device_and_expire(self):
        make(PHONE, "accountant")
        first = self.post("login", phone=PHONE, password=PASSWORD).data["token"]
        second = self.post("login", phone=PHONE, password=PASSWORD).data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {first}")
        self.assertEqual(len(self.client.get("/api/auth/sessions/").data), 2)
        self.client.post("/api/auth/logout/")
        self.assertEqual(self.client.get("/api/auth/profile/").status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {second}")
        self.assertEqual(self.client.get("/api/auth/profile/").status_code, 200)
        AuthSession.objects.update(last_seen=timezone.now() - timedelta(days=15))
        self.assertEqual(self.client.get("/api/auth/profile/").status_code, 401)

    @override_settings(OTP_BACKEND="")
    def test_without_sms_provider_codes_are_refused(self):
        self.assertEqual(self.post("otp/request", phone=PHONE, purpose="login").status_code, 503)

    def test_owner_manages_staff_logins(self):
        staff = make(PHONE, "delivery")
        self.client.force_authenticate(make("9000000001", "owner"))
        url = f"/api/auth/staff/{staff.id}/"
        self.assertEqual(self.client.patch(url, {"is_active": False}, format="json").data["is_active"], False)
        self.client.force_authenticate(make("9000000002", "owner", test_dairy("other")))
        self.assertEqual(self.client.patch(url, {"is_active": True}, format="json").status_code, 404)

    def test_owner_can_switch_off_an_action_and_assign_routes(self):
        from datetime import date

        from .models import Delivery, Product

        owner = make("9000000001", "owner")
        manager = make("9000000003", "manager")
        driver = make(PHONE, "delivery")
        product = Product.objects.create(dairy=self.dairy, name="Milk", unit="L")
        for route in ("East", "West"):
            customer = Customer.objects.create(dairy=self.dairy, name=route, route=route)
            Delivery.objects.create(dairy=self.dairy, customer=customer, product=product, date=date.today(),
                                    quantity=1, route=route, status="Pending")
        self.client.force_authenticate(owner)
        patch_url = "/api/auth/staff/{}/"
        bad = self.client.patch(patch_url.format(manager.id), {"denied_actions": ["x.y"]}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.client.patch(patch_url.format(manager.id), {"denied_actions": ["customers.create"]}, format="json")
        self.client.patch(patch_url.format(driver.id), {"assigned_routes": ["East"]}, format="json")
        self.client.force_authenticate(User.objects.get(pk=manager.pk))
        self.assertEqual(self.client.get("/api/customers/").status_code, 200)
        self.assertEqual(self.client.post("/api/customers/", {"name": "N"}, format="json").status_code, 403)
        self.client.force_authenticate(User.objects.get(pk=driver.pk))
        self.assertEqual([d["route"] for d in self.client.get("/api/deliveries/").data], ["East"])
