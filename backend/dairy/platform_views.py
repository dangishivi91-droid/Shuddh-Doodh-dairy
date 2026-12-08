"""Dairy settings (for owners) and SaaS platform administration (super admin)."""
import re

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils.text import slugify
from rest_framework import serializers, viewsets
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .auth_views import normalise_phone
from .billing import audit
from .models import Customer, Dairy, UserProfile
from .permissions import IsOwnerOrManager, IsSuperAdmin, get_role
from .tenancy import request_dairy

SETTINGS_FIELDS = [
    "id", "name", "slug", "phone", "email", "address", "logo_url", "gst_number",
    "timezone", "currency", "default_language", "enabled_languages", "invoice_prefix",
    "payment_due_days", "request_cutoff_hour", "tax_enabled", "late_fee_amount", "late_fee_after_days",
    "reminder_days_before", "reminder_on_due_date", "reminder_repeat_days", "plan", "subscription_ends_on", "is_active",
]


class DairySettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = Dairy
        fields = SETTINGS_FIELDS
        # Owners cannot change their own plan, expiry or suspension.
        read_only_fields = ["id", "slug", "plan", "subscription_ends_on", "is_active"]

    def validate_invoice_prefix(self, value):
        if not re.fullmatch(r"[A-Z0-9]{1,10}", value or ""):
            raise serializers.ValidationError("Use 1-10 capital letters or digits.")
        return value


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def dairy_settings(request):
    dairy = request_dairy(request)
    if dairy is None:
        return Response({"error": "No dairy is linked to this login."}, status=404)
    if request.method == "GET":
        return Response(DairySettingsSerializer(dairy).data)
    if get_role(request.user) not in {"owner", "manager"}:
        return Response({"error": "Only the owner or a manager can change dairy settings."}, status=403)
    serializer = DairySettingsSerializer(dairy, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    audit(request.user, "dairy.settings", dairy, fields=",".join(request.data.keys()))
    return Response(serializer.data)


@api_view(["GET"])
@permission_classes([AllowAny])
def public_dairies(request):
    """Active dairies a customer can sign up with (name + slug only)."""
    return Response(list(Dairy.objects.filter(is_active=True).order_by("name").values("name", "slug")))


class PlatformDairySerializer(serializers.ModelSerializer):
    customers = serializers.SerializerMethodField()
    members = serializers.SerializerMethodField()
    is_usable = serializers.BooleanField(read_only=True)
    owner_name = serializers.CharField(write_only=True, required=False)
    owner_phone = serializers.CharField(write_only=True, required=False)
    owner_password = serializers.CharField(write_only=True, required=False, style={"input_type": "password"})

    class Meta:
        model = Dairy
        fields = SETTINGS_FIELDS + ["grace_days", "created_at", "customers", "members", "is_usable",
                                    "owner_name", "owner_phone", "owner_password"]
        read_only_fields = ["id", "slug", "created_at"]

    def get_customers(self, obj):
        return Customer.objects.filter(dairy=obj).count()

    def get_members(self, obj):
        return obj.members.count()

    def validate(self, attrs):
        if self.instance is None:
            phone = normalise_phone(attrs.get("owner_phone"))
            if not attrs.get("owner_name") or len(phone) != 10 or not attrs.get("owner_password"):
                raise serializers.ValidationError("Owner name, 10-digit mobile and password are required.")
            if User.objects.filter(username=phone).exists():
                raise serializers.ValidationError({"owner_phone": "This mobile number already has an account."})
            try:
                validate_password(attrs["owner_password"])
            except ValidationError as error:
                raise serializers.ValidationError({"owner_password": list(error.messages)})
            attrs["owner_phone"] = phone
        return attrs

    @transaction.atomic
    def create(self, validated):
        owner_name = validated.pop("owner_name")
        owner_phone = validated.pop("owner_phone")
        owner_password = validated.pop("owner_password")
        base = slugify(validated["name"])[:50] or "dairy"
        slug, n = base, 2
        while Dairy.objects.filter(slug=slug).exists():
            slug, n = f"{base}-{n}", n + 1
        dairy = Dairy.objects.create(slug=slug, **validated)
        user = User.objects.create_user(username=owner_phone, password=owner_password, first_name=owner_name[:150])
        UserProfile.objects.create(user=user, dairy=dairy, phone=owner_phone, role=UserProfile.Role.OWNER)
        return dairy

    def update(self, instance, validated):
        for key in ("owner_name", "owner_phone", "owner_password"):
            validated.pop(key, None)
        return super().update(instance, validated)


class PlatformDairyViewSet(viewsets.ModelViewSet):
    """Super admin: onboard dairies, change plans, suspend/activate, see usage."""

    permission_classes = [IsSuperAdmin]
    serializer_class = PlatformDairySerializer
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        return Dairy.objects.order_by("name")

    def perform_update(self, serializer):
        dairy = serializer.save()
        audit(self.request.user, "platform.dairy.update", dairy, fields=",".join(self.request.data.keys()))
