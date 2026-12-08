"""Stock held at branches or other locations.

The dairy's total stock does not change on a transfer; it only moves between places.
Whatever is not at a branch is at the main location (a null location), which is also
where collections, production and deliveries post.
"""
from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response

from . import billing, inventory
from .models import Product, StockLocation, StockTransfer
from .permissions import RolePermission
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy

ZERO = Decimal("0")
MAIN = "Main"


def _moved(product, **where):
    qs = StockTransfer.objects.filter(product=product, status="posted", **where)
    return qs.aggregate(s=Sum("quantity"))["s"] or ZERO


def at_location(product, location):
    """Quantity of a product at one place (location None = main)."""
    if location is not None:
        return _moved(product, to_location=location) - _moved(product, from_location=location)
    sent = _moved(product, from_location__isnull=True)
    returned = _moved(product, to_location__isnull=True)
    return inventory.stock_on_hand(product) - sent + returned


class StockLocationSerializer(TenantModelSerializer):
    class Meta:
        model = StockLocation
        fields = ["id", "name", "is_active"]

    def validate_name(self, name):
        name = " ".join(name.split())
        dairy = request_dairy(self.context["request"])
        clash = StockLocation.objects.filter(dairy=dairy, name__iexact=name)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists() or name.casefold() == MAIN.casefold():
            raise serializers.ValidationError("This location name is already used.")
        return name


class StockLocationViewSet(TenantViewSetMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                           viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = set()
    queryset = StockLocation.objects.order_by("name")
    serializer_class = StockLocationSerializer


class StockTransferSerializer(TenantModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    from_name = serializers.CharField(source="from_location.name", read_only=True, default=MAIN)
    to_name = serializers.CharField(source="to_location.name", read_only=True, default=MAIN)
    quantity = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))

    class Meta:
        model = StockTransfer
        fields = "__all__"
        read_only_fields = ["status", "reverse_reason", "created_by", "created_at"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if attrs.get("from_location") == attrs.get("to_location"):
            raise serializers.ValidationError("Choose two different locations.")
        if attrs.get("date") and attrs["date"] > date.today():
            raise serializers.ValidationError({"date": "A transfer cannot be in the future."})
        return attrs


class StockTransferViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    """Transfers are never edited; a wrong one is reversed with a reason."""

    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = set()
    queryset = StockTransfer.objects.select_related("product", "from_location", "to_location").order_by("-date", "-id")
    serializer_class = StockTransferSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            product = Product.objects.select_for_update().get(pk=data["product"].pk)
            available = at_location(product, data.get("from_location"))
            if data["quantity"] > available:
                return Response({"error": f"Only {available} {product.unit} at the sending location."}, status=400)
            transfer = serializer.save(dairy=request_dairy(request), created_by=request.user,
                                       date=data.get("date") or date.today())
            billing.audit(request.user, "stock_transfer.create", transfer, quantity=transfer.quantity)
        return Response(self.get_serializer(transfer).data, status=201)

    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        reason = (request.data.get("reason") or "").strip()
        if not reason:
            return Response({"error": "Give a reason for reversing."}, status=400)
        with transaction.atomic():
            transfer = self.get_object()
            product = Product.objects.select_for_update().get(pk=transfer.product_id)
            transfer.refresh_from_db()
            if transfer.status != "posted":
                return Response({"error": "Already reversed."}, status=400)
            if transfer.quantity > at_location(product, transfer.to_location):
                return Response({"error": "That stock has already moved on from the receiving location."}, status=400)
            transfer.status, transfer.reverse_reason = "reversed", reason[:255]
            transfer.save(update_fields=["status", "reverse_reason"])
            billing.audit(request.user, "stock_transfer.reverse", transfer, reason=reason)
        return Response(self.get_serializer(transfer).data)


@api_view(["GET"])
@permission_classes([RolePermission])
def location_stock(request):
    dairy = request_dairy(request)
    locations = list(StockLocation.objects.filter(dairy=dairy).order_by("name"))
    rows = []
    for product in Product.objects.filter(dairy=dairy, track_inventory=True).order_by("name"):
        rows.append({
            "product": product.name, "unit": product.unit,
            "total": str(inventory.stock_on_hand(product)),
            "main": str(at_location(product, None)),
            "branches": {str(place.id): str(at_location(product, place)) for place in locations},
        })
    return Response({"locations": StockLocationSerializer(locations, many=True).data, "rows": rows})


location_stock.cls.read_roles = {"accountant"}
