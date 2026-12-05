from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import CollectionRecord, Vendor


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

    def test_customer_list_is_public(self):
        response = self.client.get("/api/customers/")

        self.assertEqual(response.status_code, 200)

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
        vendor = Vendor.objects.create(name="Test supplier")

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
