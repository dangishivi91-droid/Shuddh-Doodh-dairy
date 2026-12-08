"""Authentication: phone + password login with DRF tokens, and role info."""
import re

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import billing
from .models import (
    Customer, Dairy, Delivery, FinanceTransaction, Invoice, Payment, Subscription, UserProfile,
)
from .tenancy import request_dairy
from .permissions import IsOwnerOrManager, get_role

STAFF_ROLE_CHOICES = {
    UserProfile.Role.MANAGER,
    UserProfile.Role.ACCOUNTANT,
    UserProfile.Role.COLLECTION,
    UserProfile.Role.DELIVERY,
}


class AuthThrottle(AnonRateThrottle):
    """Limits login/sign-up attempts per IP address."""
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

    with transaction.atomic():
        user = User.objects.create_user(
            username=phone, password=password, email=email, first_name=name[:150]
        )
        customer = Customer.objects.create(
            dairy=dairy, name=name, phone=phone, address=address, email=email
        )
        UserProfile.objects.create(
            user=user, dairy=dairy, phone=phone, role=UserProfile.Role.CUSTOMER, customer=customer
        )
    token, _ = Token.objects.get_or_create(user=user)
    return Response(
        {"token": token.key, "user": serialize_user(user)},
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

    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": serialize_user(user)})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_view(request):
    Token.objects.filter(user=request.user).delete()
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
    Token.objects.filter(user=user).delete()
    token = Token.objects.create(user=user)
    return Response({"token": token.key})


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
        UserProfile.objects.create(user=user, dairy=request_dairy(request), phone=phone, role=role)
    return Response(serialize_user(user), status=201)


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
             "net_payable": str(i.net_payable), "due": str(billing.money(i.subtotal - billing.invoice_paid(i))),
             "due_date": i.due_date}
            for i in invoices
        ],
        "payments": [
            {"id": p.id, "date": p.date, "amount": str(p.amount), "method": p.get_method_display()}
            for p in payments
        ],
        "transactions": [
            {"id": t.id, "date": t.date, "type": t.transaction_type,
             "amount": str(t.amount), "method": t.method}
            for t in legacy
        ],
    })
