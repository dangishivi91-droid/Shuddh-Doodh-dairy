"""One-time codes for mobile-number sign in, sign up and password reset.

Codes are stored only as a keyed hash, expire in 5 minutes, allow 5 tries and
work once. A phone can ask for 3 codes in 10 minutes.

Delivery: ``DJANGO_OTP_BACKEND=console`` (default while DEBUG is on) prints the code
in the server log for local testing. Production needs an SMS provider; until one is
set up, code requests are refused instead of silently going nowhere.
"""
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from .models import OtpCode

logger = logging.getLogger("dairy.otp")

PURPOSES = ("login", "signup", "reset")
LIFETIME = timedelta(minutes=5)
WINDOW = timedelta(minutes=10)
MAX_PER_WINDOW = 3
MAX_ATTEMPTS = 5


class OtpError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _digest(phone, purpose, code):
    return salted_hmac("dairy.otp", f"{phone}:{purpose}:{code}", algorithm="sha256").hexdigest()


def available():
    return settings.OTP_BACKEND == "console"


def deliver(phone, code):
    """Send the code. Add SMS providers here."""
    logger.warning("Local test OTP for %s: %s", phone, code)


def request_code(phone, purpose, send=True):
    """Make a code. With send=False nothing is delivered but limits still count,
    so a caller cannot tell whether a number is registered."""
    if not available():
        raise OtpError("OTP messages are not set up on this server. Use your password.", 503)
    now = timezone.now()
    if OtpCode.objects.filter(phone=phone, created_at__gt=now - WINDOW).count() >= MAX_PER_WINDOW:
        raise OtpError("Too many codes asked. Please wait 10 minutes.", 429)
    OtpCode.objects.filter(created_at__lt=now - timedelta(days=1)).delete()
    OtpCode.objects.filter(phone=phone, purpose=purpose, used=False).update(used=True)
    code = f"{secrets.randbelow(1_000_000):06d}"
    OtpCode.objects.create(phone=phone, purpose=purpose, code_hash=_digest(phone, purpose, code),
                           expires_at=now + LIFETIME, used=not send)
    if send:
        deliver(phone, code)


def verify(phone, purpose, code):
    """True once for the right, unexpired code."""
    record = OtpCode.objects.filter(
        phone=phone, purpose=purpose, used=False, expires_at__gt=timezone.now()).order_by("-id").first()
    if record is None or record.attempts >= MAX_ATTEMPTS:
        return False
    # Count the try with a conditional update so parallel guesses cannot exceed the limit.
    from django.db.models import F

    counted = OtpCode.objects.filter(pk=record.pk, used=False, attempts__lt=MAX_ATTEMPTS).update(
        attempts=F("attempts") + 1)
    if not counted or not constant_time_compare(record.code_hash, _digest(phone, purpose, str(code).strip())):
        return False
    return bool(OtpCode.objects.filter(pk=record.pk, used=False).update(used=True))
