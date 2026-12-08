"""Tenant (dairy) isolation.

Every request from dairy staff or customers is bound to exactly one Dairy.
ViewSets only ever see that dairy's rows, new rows are stamped with it, and
serializers refuse links to another dairy's records. This is enforced on the
server, not only hidden in the UI.
"""
from rest_framework import serializers

from .models import Dairy


def get_dairy(user):
    if not user or not getattr(user, "is_authenticated", False):
        return None
    profile = getattr(user, "profile", None)
    if profile is not None:
        return profile.dairy
    # Clerk single-sign-on users are allow-listed for the original dairy.
    if user.__class__.__name__ == "ClerkUser":
        return Dairy.objects.order_by("id").first()
    return None


def request_dairy(request):
    if not hasattr(request, "_cached_dairy"):
        request._cached_dairy = get_dairy(request.user)
    return request._cached_dairy


class TenantModelSerializer(serializers.ModelSerializer):
    """ModelSerializer that hides ``dairy`` and blocks cross-dairy links."""

    def get_fields(self):
        fields = super().get_fields()
        if "dairy" in fields:
            fields["dairy"].read_only = True
        return fields

    def validate(self, attrs):
        attrs = super().validate(attrs)
        request = self.context.get("request")
        dairy = request_dairy(request) if request else None
        if dairy is not None:
            for name, value in attrs.items():
                owner = getattr(value, "dairy_id", None)
                if owner is not None and owner != dairy.id:
                    raise serializers.ValidationError({name: "Not found."})
        return attrs


class TenantViewSetMixin:
    """Limit a ViewSet to the current user's dairy."""

    def get_queryset(self):
        qs = super().get_queryset()
        dairy = request_dairy(self.request)
        if dairy is None:
            return qs.none()
        return qs.filter(dairy=dairy)

    def perform_create(self, serializer):
        serializer.save(dairy=request_dairy(self.request))
