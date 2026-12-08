"""Customer and vendor self-service.

Customers only *ask*; nothing changes until staff approve. Vendors only read
their own supply, quality, statement and payments.
"""
from datetime import date, datetime, timedelta

from django.contrib.auth.models import User
from django.db import transaction
from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import billing, notifications, procurement
from .auth_views import _password_errors, normalise_phone
from .models import (
    CollectionRecord, Delivery, PriceRule, Product, ServiceRequest, Subscription, SubscriptionPause,
    UserProfile, Vendor, VendorPayment,
)
from .permissions import FULL_ACCESS_ROLES, RolePermission, get_role
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy

Kind = ServiceRequest.Kind


def _profile(request):
    profile = getattr(request.user, "profile", None)
    if profile is None or profile.dairy is None or not profile.dairy.is_usable:
        return None
    return profile


def earliest_change_date(dairy, now=None):
    """Tomorrow, or the day after once today's cut-off hour has passed."""
    now = now or timezone.localtime()
    days = 1 if now.hour < dairy.request_cutoff_hour else 2
    return now.date() + timedelta(days=days)


class ServiceRequestSerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True, default=None)
    subscription_name = serializers.SerializerMethodField()

    class Meta:
        model = ServiceRequest
        fields = "__all__"
        read_only_fields = ["customer", "status", "response", "decided_by", "decided_at", "created_at"]

    def get_subscription_name(self, obj):
        sub = obj.subscription
        return f"{sub.product.name} {sub.quantity}" if sub else None


def _validate_request(data, customer, dairy):
    kind = data["kind"]
    first = earliest_change_date(dairy)
    sub, product = data.get("subscription"), data.get("product")
    if sub and sub.customer_id != customer.id:
        raise serializers.ValidationError({"subscription": "Not found."})
    if product and (product.dairy_id != dairy.id or not product.is_active or product.raw_milk_type):
        raise serializers.ValidationError({"product": "Not found."})
    if kind in (Kind.PAUSE, Kind.QUANTITY, Kind.EXTRA):
        start = data.get("from_date")
        if not start or start < first:
            raise serializers.ValidationError({"from_date": f"The earliest date you can choose is {first}."})
    if kind in (Kind.PAUSE, Kind.QUANTITY) and (not sub or sub.status == Subscription.Status.CANCELLED):
        raise serializers.ValidationError({"subscription": "Choose your subscription."})
    if kind == Kind.PAUSE and (not data.get("to_date") or data["to_date"] < data["from_date"]):
        raise serializers.ValidationError({"to_date": "Choose the last day of the pause."})
    if kind in (Kind.QUANTITY, Kind.EXTRA) and not (data.get("quantity") and data["quantity"] > 0):
        raise serializers.ValidationError({"quantity": "Enter a quantity above zero."})
    if kind == Kind.EXTRA and not product:
        raise serializers.ValidationError({"product": "Choose a product."})
    if kind in (Kind.ADDRESS, Kind.COMPLAINT) and not (data.get("message") or "").strip():
        raise serializers.ValidationError({"message": "Please write the details."})


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def my_requests(request):
    profile = _profile(request)
    if not profile or not profile.customer:
        return Response({"error": "No customer account is linked to this login."}, status=404)
    customer, dairy = profile.customer, profile.dairy
    if request.method == "POST":
        serializer = ServiceRequestSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        _validate_request(serializer.validated_data, customer, dairy)
        if ServiceRequest.objects.filter(customer=customer, status="pending").count() >= 10:
            return Response({"error": "You already have 10 requests waiting."}, status=400)
        item = serializer.save(dairy=dairy, customer=customer)
        notifications.send(
            dairy.id, notifications._users(dairy.id, notifications.MANAGERS), "request",
            f"{customer.name}: {item.get_kind_display()}", item.message, "/requests")
        return Response(ServiceRequestSerializer(item).data, status=201)
    products = Product.objects.filter(dairy=dairy, is_active=True, raw_milk_type="").order_by("name")
    return Response({
        "earliest_date": earliest_change_date(dairy),
        "products": [{"id": p.id, "name": p.name, "unit": p.unit,
                      "rate": str(billing.price_for(p, customer))} for p in products],
        "requests": ServiceRequestSerializer(ServiceRequest.objects.filter(customer=customer)[:50], many=True).data,
    })


@transaction.atomic
def apply_request(item, user):
    """Carry out an approved request."""
    if item.kind == Kind.PAUSE:
        SubscriptionPause.objects.create(
            subscription=item.subscription, from_date=item.from_date, to_date=item.to_date,
            reason="Customer request")
        item.subscription.deliveries.filter(
            date__range=(item.from_date, item.to_date), status=Delivery.Status.PENDING, invoice__isnull=True
        ).delete()
    elif item.kind == Kind.QUANTITY:
        old = Subscription.objects.select_for_update().get(pk=item.subscription_id)
        start = max(item.from_date, date.today())
        if old.end_date and old.end_date < start:
            raise billing.BillingError("That subscription has already ended.")
        if start <= old.start_date:
            old.quantity = item.quantity
            old.save(update_fields=["quantity"])
        else:
            # Keep history: close the old plan the day before and start a new one.
            Subscription.objects.create(
                dairy=old.dairy, customer=old.customer, product=old.product, quantity=item.quantity,
                rate=old.rate, schedule=old.schedule, weekdays=old.weekdays, start_date=start,
                end_date=old.end_date, status=old.status)
            old.end_date = start - timedelta(days=1)
            old.save(update_fields=["end_date"])
        old.deliveries.filter(date__gte=start, status=Delivery.Status.PENDING, invoice__isnull=True).delete()
    elif item.kind == Kind.EXTRA:
        Delivery.objects.create(
            dairy=item.dairy, customer=item.customer, product=item.product, date=item.from_date,
            quantity=item.quantity, planned_quantity=item.quantity, area=item.customer.area,
            route=item.customer.route, status=Delivery.Status.PENDING, reason="Extra requested by customer",
            rate=billing.price_for(item.product, item.customer, item.from_date, item.quantity))
    elif item.kind == Kind.ADDRESS:
        item.customer.address = item.message[:255]
        item.customer.save(update_fields=["address"])


class ServiceRequestViewSet(TenantViewSetMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "delivery"}
    write_roles = set()
    queryset = ServiceRequest.objects.select_related("customer", "product", "subscription__product")
    serializer_class = ServiceRequestSerializer

    @action(detail=True, methods=["post"])
    def decide(self, request, pk=None):
        with transaction.atomic():
            item = ServiceRequest.objects.select_for_update().get(pk=self.get_object().pk)
            approve = request.data.get("approve") is True
            reply = str(request.data.get("response") or "").strip()[:255]
            if item.status != "pending":
                return Response({"error": "This request was already decided."}, status=400)
            if not approve and not reply:
                return Response({"error": "Tell the customer why."}, status=400)
            if approve:
                try:
                    apply_request(item, request.user)
                except billing.BillingError as error:
                    return Response({"error": str(error)}, status=400)
            item.status = "approved" if approve else "rejected"
            item.response, item.decided_at = reply, timezone.now()
            item.decided_by = request.user if isinstance(request.user.pk, int) else None
            item.save(update_fields=["status", "response", "decided_by", "decided_at"])
            billing.audit(request.user, f"request.{item.status}", item, kind=item.kind)
            notifications.send(
                item.dairy_id, notifications._users(item.dairy_id, customer_id=item.customer_id), "request",
                f"Your request was {item.status}: {item.get_kind_display()}", reply, "/my")
        return Response(self.get_serializer(item).data)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_supply(request):
    """A vendor's own milk, quality, statement and payments."""
    profile = _profile(request)
    if not profile or not profile.vendor:
        return Response({"error": "No vendor account is linked to this login."}, status=404)
    vendor = profile.vendor
    try:
        end = date.fromisoformat(request.query_params.get("to") or date.today().isoformat())
        start = date.fromisoformat(request.query_params.get("from") or end.replace(day=1).isoformat())
    except ValueError:
        raise serializers.ValidationError({"date": "Use date format YYYY-MM-DD."})
    collections = CollectionRecord.objects.filter(vendor=vendor, date__range=(start, end)).order_by("-date", "-id")
    payments = VendorPayment.objects.filter(vendor=vendor, date__range=(start, end)).order_by("-date", "-id")
    return Response({
        "statement": procurement.statement(vendor, start, end),
        "balance": str(procurement.vendor_balance(vendor)),
        "dairy_name": vendor.dairy.name,
        "vendor_name": vendor.name,
        "collections": [
            {"id": c.id, "date": c.date, "shift": c.shift, "milk_type": c.milk_type, "quantity": str(c.quantity),
             "unit": c.unit, "fat": str(c.fat), "snf": str(c.snf), "rate": str(c.rate_per_litre or 0),
             "amount": str(c.net_amount), "result": c.result} for c in collections[:200]
        ],
        "payments": [
            {"id": p.id, "date": p.date, "amount": str(p.amount), "method": p.method, "kind": p.kind,
             "reference": p.reference, "status": p.status} for p in payments[:200]
        ],
    })


@api_view(["POST"])
@permission_classes([RolePermission])
def vendor_login(request, pk):
    """Owner/manager gives a vendor a portal login."""
    if get_role(request.user) not in FULL_ACCESS_ROLES:
        return Response({"error": "Only the owner or a manager can create logins."}, status=403)
    dairy = request_dairy(request)
    vendor = Vendor.objects.filter(pk=pk, dairy=dairy).first()
    if vendor is None:
        return Response({"error": "Not found."}, status=404)
    if UserProfile.objects.filter(vendor=vendor).exists():
        return Response({"error": "This vendor already has a login."}, status=400)
    phone = normalise_phone(request.data.get("phone") or vendor.phone)
    password = request.data.get("password") or ""
    if len(phone) != 10:
        return Response({"error": "A 10-digit mobile number is required."}, status=400)
    if User.objects.filter(username=phone).exists():
        return Response({"error": "This mobile number is already registered."}, status=400)
    message = _password_errors(password)
    if message:
        return Response({"error": message}, status=400)
    with transaction.atomic():
        user = User.objects.create_user(username=phone, password=password, first_name=vendor.name[:150])
        UserProfile.objects.create(user=user, dairy=dairy, phone=phone, role="vendor", vendor=vendor)
        billing.audit(request.user, "vendor.login_created", vendor, phone_last4=phone[-4:])
    return Response({"phone": phone}, status=201)


class PriceRuleSerializer(TenantModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    customer_name = serializers.CharField(source="customer.name", read_only=True, default=None)

    class Meta:
        model = PriceRule
        fields = "__all__"

    def validate(self, attrs):
        attrs = super().validate(attrs)
        start = attrs.get("effective_from", getattr(self.instance, "effective_from", None))
        end = attrs.get("effective_to", getattr(self.instance, "effective_to", None))
        if end and start and end < start:
            raise serializers.ValidationError({"effective_to": "Must be after the start date."})
        if "rate" in attrs and attrs["rate"] <= 0:
            raise serializers.ValidationError({"rate": "Rate must be above zero."})
        return attrs


class PriceRuleViewSet(TenantViewSetMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                       viewsets.ReadOnlyModelViewSet):
    """Prices are switched off, not deleted, so the history stays."""

    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = set()
    queryset = PriceRule.objects.select_related("product", "customer")
    serializer_class = PriceRuleSerializer

    def perform_create(self, serializer):
        rule = serializer.save(dairy=request_dairy(self.request))
        billing.audit(self.request.user, "price.create", rule, rate=rule.rate, product=rule.product_id)

    def perform_update(self, serializer):
        old = serializer.instance.rate
        rule = serializer.save()
        billing.audit(self.request.user, "price.update", rule, old_rate=old, rate=rule.rate, active=rule.is_active)
