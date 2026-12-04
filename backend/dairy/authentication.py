from functools import lru_cache

import jwt
from django.conf import settings
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientError, PyJWTError
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied


@lru_cache(maxsize=1)
def _clerk_jwks_client(url):
    return PyJWKClient(url, timeout=5)


class ClerkUser:
    def __init__(self, claims):
        self.id = claims["sub"]
        self.username = self.id
        self.email = claims.get("email")
        self.is_active = True
        self.is_authenticated = True
        self.is_anonymous = False

    def __str__(self):
        return self.id


class ClerkJWTAuthentication(BaseAuthentication):
    def authenticate(self, request):
        auth = get_authorization_header(request).split()
        if not auth:
            return None
        if auth[0].lower() != b"bearer":
            return None
        if len(auth) != 2:
            raise AuthenticationFailed("Invalid bearer token header.")

        if not settings.CLERK_ISSUER or not settings.CLERK_JWKS_URL:
            raise AuthenticationFailed(
                "Clerk API authentication is not configured on the backend."
            )

        try:
            signing_key = _clerk_jwks_client(
                settings.CLERK_JWKS_URL
            ).get_signing_key_from_jwt(auth[1].decode("utf-8"))
            claims = jwt.decode(
                auth[1],
                signing_key.key,
                algorithms=["RS256"],
                issuer=settings.CLERK_ISSUER,
                options={
                    "require": ["exp", "iss", "sub"],
                    "verify_aud": False,
                },
            )
        except (PyJWKClientError, PyJWTError, UnicodeDecodeError, ValueError) as error:
            raise AuthenticationFailed("Invalid or expired Clerk session token.") from error

        if claims["sub"] not in settings.CLERK_ALLOWED_USER_IDS:
            raise PermissionDenied(
                "This Clerk account is not allowed to access the dairy workspace."
            )

        return ClerkUser(claims), claims

    def authenticate_header(self, request):
        return "Bearer"
