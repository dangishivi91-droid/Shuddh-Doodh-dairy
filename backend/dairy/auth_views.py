"""Authentication: phone + password login with DRF tokens, and role info."""
import re

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import billing, otp, sessions
from .models import (
    AuthSession, Customer, Dairy, Delivery, FinanceTransaction, Invoice, Payment, Subscription, UserProfile,
)
from .tenancy import request_dairy
from .permissions import ALL_PERMISSIONS, IsOwnerOrManager, get_role

STAFF_ROLE_CHOICES = {
    UserProfile.Role.MANAGER,
    UserProfile.Role.ACCOUNTANT,
    UserProfile.Role.COLLECTION,
    UserProfile.Role.DELIVERY,
}


class AuthThrottle(AnonRateThrottle):
    """Limits login/sign-up attempts per IP address."""
    scope = "auth"


class OtpThrottle(AnonRateThrottle):
    scope = "auth"


def normalise_phone(value):
    digits = re.sub(r"\D", "", value or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


def serialize_user(user):
    profile = getattr(user, "profile", None)
    name = user.get_full_name() or (profile.customer.name if profile and profile.customer else user.username)
    return {
        "id": user.id,
        "name": name,
        "phone": profile.phone if profile else user.username,
        "email": user.email,
        "role": get_role(user),
        "customer_id": profile.customer_id if profile else None,
        "vendor_id": profile.vendor_id if profile else None,
        "preferred_language": profile.preferred_language if profile else "en",
        "denied_actions": (profile.denied_actions or []) if profile else [],
        "assigned_routes": (profile.assigned_routes or []) if profile else [],
        "dairy": (
            {"id": profile.dairy.id, "name": profile.dairy.name, "slug": profile.dairy.slug,
             "default_language": profile.dairy.default_language}
            if profile and profile.dairy else None
        ),
    }


def _password_errors(password, user=None):
    try:
        validate_password(password, user)
    except ValidationError as error:
        return " ".join(error.messages)
    return None


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def register(request):
    """Customer self sign-up. Creates a Customer record linked to the login."""
    name = (request.data.get("name") or "").strip()
    phone = normalise_phone(request.data.get("phone"))
    password = request.data.get("password") or ""
    email = (request.data.get("email") or "").strip()
    address = (request.data.get("address") or "").strip()

    dairy_slug = (request.data.get("dairy") or "").strip()
    dairies = Dairy.objects.filter(is_active=True)
    if dairy_slug:
        dairy = dairies.filter(slug=dairy_slug).first()
    else:
        dairy = dairies.first() if dairies.count() == 1 else None
    if dairy is None:
        return Response({"error": "Choose your dairy."}, status=400)

    if not name or not phone or not password:
        return Response({"error": "Name, phone and password are required."}, status=400)
    if len(phone) != 10:
        return Response({"error": "Enter a valid 10-digit mobile number."}, status=400)
    if User.objects.filter(username=phone).exists():
        return Response({"error": "This mobile number is already registered."}, status=400)
    message = _password_errors(password)
    if message:
        return Response({"error": message}, status=400)
    # The number must be proved with the code sent to it.
    if not otp.verify(phone, "signup", request.data.get("code") or ""):
        return Response({"error": "Wrong or expired code. Ask for a new one."}, status=400)

    with transaction.atomic():
        user = User.objects.create_user(
            username=phone, password=password, email=email, first_name=name[:150]
        )
        # The number is proved, so an existing record with it is this person's own.
        matches = list(Customer.objects.filter(dairy=dairy, phone=phone, account__isnull=True)[:2])
        customer = matches[0] if len(matches) == 1 else Customer.objects.create(
            dairy=dairy, name=name, phone=phone, address=address, email=email
        )
        UserProfile.objects.create(
            user=user, dairy=dairy, phone=phone, role=UserProfile.Role.CUSTOMER, customer=customer
        )
    return Response(
        {"token": sessions.start(user, request), "user": serialize_user(user)},
        status=status.HTTP_201_CREATED,
    )


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def login_view(request):
    phone = normalise_phone(request.data.get("phone"))
    password = request.data.get("password") or ""
    if not phone or not password:
        return Response({"error": "Mobile number and password are required."}, status=400)

    user = authenticate(username=phone, password=password)
    if not user:
        return Response({"error": "Wrong mobile number or password."}, status=401)

    return Response({"token": sessions.start(user, request), "user": serialize_user(user)})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([OtpThrottle])
def otp_request(request):
    phone = normalise_phone(request.data.get("phone"))
    purpose = request.data.get("purpose") or "login"
    if len(phone) != 10 or purpose not in otp.PURPOSES:
        return Response({"error": "Enter a valid 10-digit mobile number."}, status=400)
    registered = User.objects.filter(username=phone, is_active=True).exists()
    try:
        otp.request_code(phone, purpose, send=(not registered) if purpose == "signup" else registered)
    except otp.OtpError as error:
        return Response({"error": str(error)}, status=error.status)
    return Response({"message": "If this number can use this, a 6-digit code has been sent to it."})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def otp_login(request):
    phone = normalise_phone(request.data.get("phone"))
    user = User.objects.filter(username=phone, is_active=True).first()
    if not otp.verify(phone, "login", request.data.get("code") or "") or user is None:
        return Response({"error": "Wrong or expired code."}, status=401)
    return Response({"token": sessions.start(user, request), "user": serialize_user(user)})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def password_reset(request):
    phone = normalise_phone(request.data.get("phone"))
    new = request.data.get("new_password") or ""
    user = User.objects.filter(username=phone, is_active=True).first()
    message = _password_errors(new, user)
    if message:
        return Response({"error": message}, status=400)
    if not otp.verify(phone, "reset", request.data.get("code") or "") or user is None:
        return Response({"error": "Wrong or expired code."}, status=400)
    user.set_password(new)
    user.save(update_fields=["password"])
    sessions.end_all(user)
    return Response({"message": "Password changed. Please sign in."})


@api_view(["GET", "DELETE"])
@permission_classes([IsAuthenticated])
def my_sessions(request):
    """List signed-in devices; DELETE signs out all the other ones."""
    rows = AuthSession.objects.filter(user=request.user).order_by("-last_seen")
    current = getattr(request.auth, "pk", None)
    if request.method == "DELETE":
        rows.exclude(pk=current).delete()
        return Response({"message": "Signed out on other devices."})
    return Response([
        {"id": s.id, "device": s.device, "signed_in": s.created_at, "last_used": s.last_seen,
         "current": s.id == current}
        for s in rows if not sessions.is_expired(s)
    ])


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_view(request):
    if isinstance(request.auth, AuthSession):
        request.auth.delete()
    return Response({"message": "Logged out."})


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def user_profile(request):
    user = request.user
    if request.method == "PATCH" and hasattr(user, "profile"):
        language = request.data.get("preferred_language")
        if language:
            user.profile.preferred_language = str(language)[:10]
            user.profile.save(update_fields=["preferred_language"])
    if not hasattr(user, "username") or user.__class__.__name__ == "ClerkUser":
        return Response({"user": {"id": user.id, "name": user.id, "role": "owner"}})
    return Response({"user": serialize_user(user)})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    user = request.user
    old = request.data.get("old_password") or ""
    new = request.data.get("new_password") or ""
    if not user.check_password(old):
        return Response({"error": "Current password is wrong."}, status=400)
    message = _password_errors(new, user)
    if message:
        return Response({"error": message}, status=400)
    user.set_password(new)
    user.save()
    sessions.end_all(user)
    return Response({"token": sessions.start(user, request)})


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated, IsOwnerOrManager])
def staff_accounts(request):
    """Owner/manager list and create staff logins."""
    if request.method == "GET":
        profiles = UserProfile.objects.select_related("user", "dairy").filter(
            dairy=request_dairy(request)
        ).exclude(
            role__in=[UserProfile.Role.CUSTOMER, UserProfile.Role.VENDOR]
        ).order_by("role", "phone")
        return Response([serialize_user(p.user) | {"is_active": p.user.is_active} for p in profiles])

    name = (request.data.get("name") or "").strip()
    phone = normalise_phone(request.data.get("phone"))
    password = request.data.get("password") or ""
    role = request.data.get("role")
    if role not in STAFF_ROLE_CHOICES:
        return Response({"error": "Choose a valid staff role."}, status=400)
    if role == UserProfile.Role.MANAGER and get_role(request.user) != "owner":
        return Response({"error": "Only the owner can create managers."}, status=403)
    if not name or len(phone) != 10:
        return Response({"error": "Name and a 10-digit mobile number are required."}, status=400)
    if User.objects.filter(username=phone).exists():
        return Response({"error": "This mobile number is already registered."}, status=400)
    message = _password_errors(password)
    if message:
        return Response({"error": message}, status=400)
    with transaction.atomic():
        user = User.objects.create_user(username=phone, password=password, first_name=name[:150])
        profile = UserProfile.objects.create(user=user, dairy=request_dairy(request), phone=phone, role=role)
        billing.audit(request.user, "staff.create", profile, role=role)
    return Response(serialize_user(user), status=201)


@api_view(["PATCH"])
@permission_classes([IsAuthenticated, IsOwnerOrManager])
def staff_account(request, pk):
    """Switch a staff login on/off or set a new password for it."""
    profile = UserProfile.objects.select_related("user").filter(
        user_id=pk, dairy=request_dairy(request), role__in=STAFF_ROLE_CHOICES).first()
    if profile is None:
        return Response({"error": "Staff login not found."}, status=404)
    if profile.role == UserProfile.Role.MANAGER and get_role(request.user) != "owner":
        return Response({"error": "Only the owner can change managers."}, status=403)
    user = profile.user
    password = request.data.get("password")
    if password:
        message = _password_errors(password, user)
        if message:
            return Response({"error": message}, status=400)
        user.set_password(password)
    if "is_active" in request.data:
        user.is_active = str(request.data["is_active"]).lower() in {"1", "true"}
    user.save()
    changed = []
    if "denied_actions" in request.data:
        denied = request.data["denied_actions"]
        if not isinstance(denied, list) or not set(map(str, denied)) <= set(ALL_PERMISSIONS):
            return Response({"error": "Unknown permission."}, status=400)
        profile.denied_actions = sorted(set(denied))
        changed.append("denied_actions")
    if "assigned_routes" in request.data:
        routes = request.data["assigned_routes"]
        if not isinstance(routes, list):
            return Response({"error": "Routes must be a list."}, status=400)
        profile.assigned_routes = [str(r).strip()[:100] for r in routes if str(r).strip()]
        changed.append("assigned_routes")
    if changed:
        profile.save(update_fields=changed)
        billing.audit(request.user, "staff.permissions", profile,
                      denied=profile.denied_actions, routes=profile.assigned_routes)
    if password or not user.is_active:
        sessions.end_all(user)
    billing.audit(request.user, "staff.update", profile, active=user.is_active, password_reset=bool(password))
    return Response(serialize_user(user) | {"is_active": user.is_active})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_account(request):
    """Self-service data for a customer: own deliveries and bills."""
    profile = getattr(request.user, "profile", None)
    if not profile or not profile.customer:
        return Response({"error": "No customer account is linked to this login."}, status=404)
    customer = profile.customer
    deliveries = Delivery.objects.filter(customer=customer).select_related("product").order_by("-date")[:200]
    invoices = Invoice.objects.filter(customer=customer, status=Invoice.Status.POSTED).order_by("-invoice_date")
    payments = Payment.objects.filter(customer=customer, status=Payment.Status.POSTED).order_by("-date")
    subscriptions = Subscription.objects.filter(customer=customer).exclude(
        status=Subscription.Status.CANCELLED).select_related("product")
    # Older records that were entered as plain finance transactions.
    legacy = FinanceTransaction.objects.filter(
        party__iexact=customer.name,
        transaction_type__in=["Sale invoice", "Customer receipt"],
    ).order_by("-date")
    return Response({
        "customer": {"id": customer.id, "name": customer.name, "phone": customer.phone,
                     "address": customer.address},
        "outstanding": str(billing.customer_balance(customer)),
        "advance": str(billing.unallocated_advance(customer)),
        "dairy_name": customer.dairy.name,
        "statement": billing.ledger_rows(customer),
        "subscriptions": [
            {"id": s.id, "product": s.product.name, "quantity": str(s.quantity),
             "schedule": s.get_schedule_display(), "status": s.status,
             "rate": str(billing.effective_rate(s))}
            for s in subscriptions
        ],
        "deliveries": [
            {"id": d.id, "date": d.date, "product": d.product.name,
             "quantity": str(d.quantity), "status": d.status,
             "rate": str(d.rate) if d.rate is not None else None}
            for d in deliveries
        ],
        "invoices": [
            {"id": i.id, "number": i.number, "date": i.invoice_date,
             "period": f"{i.period_start} to {i.period_end}", "amount": str(i.subtotal),
             "net_payable": str(i.net_payable), "due": str(billing.invoice_due(i)),
             "due_date": i.due_date, "period_start": i.period_start, "period_end": i.period_end,
             "previous_balance": str(i.previous_balance),
             "items": [{"id": x.id, "description": x.description, "quantity": str(x.quantity),
                        "rate": str(x.rate), "amount": str(x.amount)} for x in i.items.all()]}
            for i in invoices.prefetch_related("items")
        ],
        "payments": [
            {"id": p.id, "date": p.date, "amount": str(p.amount), "method": p.get_method_display(),
             "reference": p.reference or ""}
            for p in payments
        ],
        "transactions": [
            {"id": t.id, "date": t.date, "type": t.transaction_type,
             "amount": str(t.amount), "method": t.method}
            for t in legacy
        ],
    })
