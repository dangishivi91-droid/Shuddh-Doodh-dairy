"""Login sessions: one per device, expiring when unused or too old.

Requests send ``Authorization: Token <key>``. Only a hash of the key is stored.
"""
import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed

from .models import AuthSession


def _hash(key):
    return hashlib.sha256(key.encode()).hexdigest()


def start(user, request=None):
    """Create a session and return the key (shown to the client once)."""
    key = secrets.token_urlsafe(32)
    device = (request.META.get("HTTP_USER_AGENT", "") if request else "")[:200]
    AuthSession.objects.create(user=user, key_hash=_hash(key), device=device)
    return key


def end_all(user):
    AuthSession.objects.filter(user=user).delete()


def is_expired(session, now=None):
    now = now or timezone.now()
    return (now - session.last_seen > timedelta(days=settings.SESSION_IDLE_DAYS)
            or now - session.created_at > timedelta(days=settings.SESSION_MAX_DAYS))


class SessionTokenAuthentication(BaseAuthentication):
    keyword = b"token"

    def authenticate(self, request):
        parts = get_authorization_header(request).split()
        if not parts or parts[0].lower() != self.keyword:
            return None
        if len(parts) != 2:
            raise AuthenticationFailed("Invalid token header.")
        key = parts[1].decode("latin-1")
        session = AuthSession.objects.select_related("user").filter(key_hash=_hash(key)).first()
        if session is None or not session.user.is_active:
            raise AuthenticationFailed("Please sign in again.")
        now = timezone.now()
        if is_expired(session, now):
            session.delete()
            raise AuthenticationFailed("Your session has expired. Please sign in again.")
        if now - session.last_seen > timedelta(hours=1):
            session.last_seen = now
            session.save(update_fields=["last_seen"])
        return session.user, session

    def authenticate_header(self, request):
        return "Token"
