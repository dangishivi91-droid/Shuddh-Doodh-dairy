
from datetime import date, timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import billing, inventory, notifications, procurement
from .models import (
    AuditLog,
    RateRule,
    VendorPayment,
    Invoice,
    InvoiceItem,
    Payment,
    Subscription,
    SubscriptionPause,
    CollectionRecord,
    Customer,
    Delivery,
    FinanceTransaction,
    Notification,
    Product,
    ProductionBatch,
    StockCount,
    StockMovement,
    Task,
    TeamMember,
    Vendor,
)
from .permissions import FULL_ACCESS_ROLES, RolePermission, get_role
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy


class CustomerSerializer(TenantModelSerializer):
    class Meta:
        model = Customer
        fields = "__all__"

    def validate_discount_percent(self, value):
        if not 0 <= value <= 100:
            raise serializers.ValidationError("Discount must be between 0 and 100.")
        request = self.context.get("request")
        old = self.instance.discount_percent if self.instance else 0
        if request and value != old and get_role(request.user) not in FULL_ACCESS_ROLES:
            raise serializers.ValidationError("Only the owner or a manager can change a discount.")
        return value


class VendorSerializer(TenantModelSerializer):
    class Meta:
        model = Vendor
        fields = "__all__"


class CollectionRecordSerializer(TenantModelSerializer):
    vendor_name = serializers.CharField(source="vendor.name", read_only=True)
    rate_rule_name = serializers.CharField(source="rate_rule.name", read_only=True, default=None)
    correction_reason = serializers.CharField(write_only=True, required=False, allow_blank=True)

    class Meta:
        model = CollectionRecord
        fields = "__all__"
        read_only_fields = [
            "gross_amount", "deduction", "bonus", "net_amount", "rate_rule",
            "rate_source", "created_by", "created_at",
        ]
        extra_kwargs = {"rate_per_litre": {"required": False}}

    def validate(self, attrs):
        attrs = super().validate(attrs)
        for field in ("quantity", "fat", "snf"):
            if field in attrs and attrs[field] < 0:
                raise serializers.ValidationError({field: "Cannot be negative."})
        if "quantity" in attrs and attrs["quantity"] <= 0:
            raise serializers.ValidationError({"quantity": "Quantity must be more than zero."})
        return attrs


class ProductSerializer(TenantModelSerializer):
    class Meta:
        model = Product
        fields = "__all__"


class DeliverySerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    invoice_number = serializers.CharField(source="invoice.number", read_only=True, default=None)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    customer_address = serializers.CharField(source="customer.address", read_only=True)
    delivery_instructions = serializers.CharField(source="customer.delivery_instructions", read_only=True)
    route_sequence = serializers.IntegerField(source="customer.route_sequence", read_only=True)

    class Meta:
        model = Delivery
        fields = "__all__"
        read_only_fields = ["invoice", "delivered_by", "subscription"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance and self.instance.invoice_id:
            raise serializers.ValidationError(
                "This delivery is already billed. Void the bill first to change it."
            )
        return attrs

    def create(self, validated_data):
        if validated_data.get("rate") is None:
            validated_data["rate"] = billing.price_for(
                validated_data["product"], validated_data["customer"], validated_data.get("date"),
                validated_data.get("quantity"))
        validated_data.setdefault("planned_quantity", validated_data.get("quantity") or 0)
        return super().create(validated_data)


class StockMovementSerializer(TenantModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)

    class Meta:
        model = StockMovement
        fields = "__all__"
        read_only_fields = ["source", "collection", "delivery", "batch", "stock_count", "created_by", "created_at"]


class FinanceTransactionSerializer(TenantModelSerializer):
    class Meta:
        model = FinanceTransaction
        fields = "__all__"


class TeamMemberSerializer(TenantModelSerializer):
    class Meta:
        model = TeamMember
        fields = "__all__"


class TaskSerializer(TenantModelSerializer):
    assignee_name = serializers.CharField(
        source="assignee.name", read_only=True, allow_null=True
    )

    class Meta:
        model = Task
        fields = "__all__"


class CustomerViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "delivery"}
    # Delivery staff can add a walk-in customer from the delivery screen.
    write_roles = {"delivery"}
    queryset = Customer.objects.all().order_by("name")
    serializer_class = CustomerSerializer

    @action(detail=True, methods=["get"])
    def ledger(self, request, pk=None):
        if get_role(request.user) not in FULL_ACCESS_ROLES | {"accountant"}:
            return Response({"error": "Not allowed."}, status=403)
        customer = self.get_object()
        return Response({
            "customer": customer.name,
            "balance": str(billing.customer_balance(customer)),
            "advance": str(billing.unallocated_advance(customer)),
            "rows": billing.ledger_rows(customer),
        })


class VendorViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "collection"}
    # Collection operators can add a new supplier at the intake counter.
    write_roles = {"collection"}
    queryset = Vendor.objects.all().order_by("name")
    serializer_class = VendorSerializer

    def get_serializer(self, *args, **kwargs):
        serializer = super().get_serializer(*args, **kwargs)
        # Bank/UPI details are visible to owner, manager and accountant only.
        if get_role(self.request.user) not in FULL_ACCESS_ROLES | {"accountant"}:
            fields = getattr(serializer, "child", serializer).fields
            for key in ("bank_account", "bank_ifsc", "upi_id", "opening_balance"):
                fields.pop(key, None)
        return serializer

    @action(detail=True, methods=["get"])
    def statement(self, request, pk=None):
        if get_role(request.user) not in FULL_ACCESS_ROLES | {"accountant"}:
            return Response({"error": "Not allowed."}, status=403)
        vendor = self.get_object()
        try:
            end = date.fromisoformat(request.query_params.get("to") or date.today().isoformat())
            start = date.fromisoformat(request.query_params.get("from") or end.replace(day=1).isoformat())
        except ValueError:
            return Response({"error": "Use date format YYYY-MM-DD."}, status=400)
        data = procurement.statement(vendor, start, end)
        data["balance"] = str(procurement.vendor_balance(vendor))
        return Response(data)


BACKDATE_DAYS = 1  # staff without full access can enter today's and yesterday's records only


def check_backdate(request, day):
    if get_role(request.user) in FULL_ACCESS_ROLES:
        return
    if day < date.today() - timedelta(days=BACKDATE_DAYS):
        raise serializers.ValidationError({"date": "Backdated entries need the owner or a manager."})


class CollectionRecordViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "collection"}
    write_roles = {"collection"}
    queryset = CollectionRecord.objects.select_related("vendor", "rate_rule").all().order_by("-date", "-id")
    serializer_class = CollectionRecordSerializer

    def _quote(self, data, vendor):
        manual = data.get("rate_per_litre")
        dairy = request_dairy(self.request)
        rule = procurement.find_rule(dairy, vendor, data.get("milk_type"), data.get("date"))
        # Manual override only for owner/manager, or when no rate rule exists yet.
        if rule and get_role(self.request.user) not in FULL_ACCESS_ROLES:
            manual = None
        return procurement.quote(
            dairy, vendor, data.get("milk_type"), data.get("date"), data.get("quantity"),
            data.get("fat"), data.get("snf"), data.get("result", "Passed"), manual,
        )

    def perform_create(self, serializer):
        data = serializer.validated_data
        data.pop("correction_reason", None)
        check_backdate(self.request, data["date"])
        q = self._quote(data, data["vendor"])
        with transaction.atomic():
            record = serializer.save(
                dairy=request_dairy(self.request),
                created_by=self.request.user if getattr(self.request.user, "pk", None) else None,
            )
            procurement.apply_quote(record, q)
            record.save()
            procurement.post_collection(record, self.request.user)
            inventory.sync_collection_stock(record, self.request.user)

    def perform_update(self, serializer):
        record = serializer.instance
        reason = (serializer.validated_data.pop("correction_reason", "") or "").strip()
        if not reason:
            raise serializers.ValidationError({"correction_reason": "Give a reason for changing a saved collection."})
        tracked = ["quantity", "fat", "snf", "milk_type", "result", "rate_per_litre", "net_amount", "date", "shift"]
        old = {field: str(getattr(record, field)) for field in tracked}
        merged = {f: serializer.validated_data.get(f, getattr(record, f)) for f in
                  ["milk_type", "date", "quantity", "fat", "snf", "result", "rate_per_litre"]}
        if "rate_per_litre" not in serializer.validated_data and record.rate_source != "manual":
            merged["rate_per_litre"] = None
        check_backdate(self.request, merged["date"])
        q = self._quote(merged, serializer.validated_data.get("vendor", record.vendor))
        with transaction.atomic():
            record = serializer.save()
            procurement.apply_quote(record, q)
            record.save()
            procurement.post_correction(record, old, reason, self.request.user)
            inventory.sync_collection_stock(record, self.request.user)

    def destroy(self, request, *args, **kwargs):
        if get_role(request.user) not in FULL_ACCESS_ROLES:
            return Response({"error": "Only the owner or a manager can delete a collection."}, status=403)
        reason = (request.query_params.get("reason") or request.data.get("reason") or "").strip()
        if not reason:
            return Response({"error": "Give a reason for deleting a collection."}, status=400)
        record = self.get_object()
        with transaction.atomic():
            inventory.sync_collection_stock(record, request.user, deleted=True)
            procurement.remove_collection(record, reason, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"])
    def quote(self, request):
        """Preview rate and amounts before saving an intake."""
        vendor = get_object_or_404(Vendor, pk=request.data.get("vendor"), dairy=request_dairy(request))
        try:
            day = date.fromisoformat(request.data.get("date") or date.today().isoformat())
        except ValueError:
            return Response({"error": "Use date format YYYY-MM-DD."}, status=400)
        data = {**request.data, "date": day}
        q = self._quote(data, vendor)
        return Response({
            "rate": str(q["rate"]), "gross": str(q["gross"]), "deduction": str(q["deduction"]),
            "bonus": str(q["bonus"]), "net": str(q["net"]), "source": q["source"],
            "rule": q["rule"].name if q["rule"] else None,
        })


class ProductViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "collection", "delivery"}
    write_roles = set()
    queryset = Product.objects.all().order_by("name")
    serializer_class = ProductSerializer


class DeliveryViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "delivery"}
    write_roles = {"delivery"}
    queryset = Delivery.objects.select_related("customer", "product", "invoice").all().order_by("-date", "route", "customer__route_sequence", "customer__name")
    serializer_class = DeliverySerializer

    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
        profile = getattr(self.request.user, "profile", None)
        if profile and profile.role == "delivery" and profile.assigned_routes:
            qs = qs.filter(route__in=profile.assigned_routes)
        if params.get("date"):
            try:
                qs = qs.filter(date=date.fromisoformat(params["date"]))
            except ValueError:
                raise serializers.ValidationError({"date": "Use date format YYYY-MM-DD."})
        if params.get("route"):
            qs = qs.filter(route=params["route"])
        if params.get("status"):
            qs = qs.filter(status=params["status"])
        if params.get("customer"):
            qs = qs.filter(customer_id=params["customer"])
        return qs

    def perform_create(self, serializer):
        check_backdate(self.request, serializer.validated_data["date"])
        with transaction.atomic():
            delivery = serializer.save(dairy=request_dairy(self.request))
            inventory.sync_delivery_stock(delivery, self.request.user)

    def update(self, request, *args, **kwargs):
        # An offline edit says which version it was made on; refuse to overwrite a newer one.
        base = request.data.get("base_updated_at")
        if base:
            current = self.get_serializer(self.get_object()).data["updated_at"]
            if current != base:
                return Response(
                    {"error": "This delivery was changed by someone else. Check it and update again."}, status=409)
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        with transaction.atomic():
            delivery = serializer.save(
                delivered_by=self.request.user if getattr(self.request.user, "pk", None) else None)
            inventory.sync_delivery_stock(delivery, self.request.user)

    def perform_destroy(self, instance):
        if instance.invoice_id:
            raise serializers.ValidationError("A billed delivery cannot be deleted.")
        with transaction.atomic():
            instance.status = Delivery.Status.CANCELLED
            inventory.sync_delivery_stock(instance, self.request.user)
            billing.audit(self.request.user, "delivery.delete", instance, customer=instance.customer_id,
                          quantity=instance.quantity)
            instance.delete()

    @action(detail=False, methods=["post"])
    def generate(self, request):
        """Create the delivery sheet for a date from active subscriptions."""
        if get_role(request.user) not in FULL_ACCESS_ROLES | {"delivery"}:
            return Response({"error": "Not allowed."}, status=403)
        try:
            day = date.fromisoformat(request.data.get("date") or date.today().isoformat())
        except ValueError:
            return Response({"error": "Use date format YYYY-MM-DD."}, status=400)
        created, paused = billing.generate_deliveries(day, request_dairy(request), request.user)
        return Response({"date": day, "created": created, "paused": paused})

    @action(detail=False, methods=["post"], url_path="bulk-status")
    def bulk_status(self, request):
        ids = request.data.get("ids") or []
        new_status = request.data.get("status")
        if new_status not in Delivery.Status.values:
            return Response({"error": "Unknown status."}, status=400)
        user = request.user if getattr(request.user, "pk", None) else None
        updated = 0
        with transaction.atomic():
            for delivery in self.get_queryset().filter(pk__in=ids, invoice__isnull=True):
                delivery.status = new_status
                delivery.delivered_by = user
                delivery.save(update_fields=["status", "delivered_by", "updated_at"])
                inventory.sync_delivery_stock(delivery, user)
                updated += 1
        return Response({"updated": updated})


class StockMovementViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    """Stock movements are append-only. Fix mistakes with an Adjustment."""

    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = set()
    queryset = StockMovement.objects.select_related("product").all().order_by("-date", "-id")
    serializer_class = StockMovementSerializer

    def perform_create(self, serializer):
        data = serializer.validated_data
        if data["movement_type"] != "Adjustment" and data["quantity"] <= 0:
            raise serializers.ValidationError({"quantity": "Use a positive quantity. Only adjustments can be negative."})
        if data["movement_type"] in ("Adjustment",) and not (data.get("note") or "").strip():
            raise serializers.ValidationError({"note": "Give a reason for the adjustment."})
        check_backdate(self.request, data["date"])
        out = data["quantity"] if data["movement_type"] in inventory.OUT_TYPES else (
            -data["quantity"] if data["movement_type"] == "Adjustment" and data["quantity"] < 0 else 0)
        try:
            if out:
                inventory.check_stock(data["product"], out)
        except billing.BillingError as error:
            raise serializers.ValidationError({"quantity": str(error)})
        before = inventory.stock_on_hand(data["product"])
        movement = serializer.save(
            dairy=request_dairy(self.request), source="manual",
            created_by=self.request.user if getattr(self.request.user, "pk", None) else None,
        )
        if movement.signed_quantity < 0:
            notifications.low_stock(movement.product, before, before + movement.signed_quantity)
        billing.audit(self.request.user, "stock.manual", movement, type=movement.movement_type,
                      quantity=movement.quantity, product=movement.product_id)


class FinanceTransactionViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = FinanceTransaction.objects.all().order_by("-date")
    serializer_class = FinanceTransactionSerializer


class TeamMemberViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = set()
    write_roles = set()
    queryset = TeamMember.objects.all().order_by("name")
    serializer_class = TeamMemberSerializer


class TaskViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "collection", "delivery"}
    write_roles = set()
    queryset = Task.objects.select_related("assignee").all().order_by("-id")
    serializer_class = TaskSerializer


class SubscriptionPauseSerializer(TenantModelSerializer):
    class Meta:
        model = SubscriptionPause
        fields = ["id", "from_date", "to_date", "reason"]


class SubscriptionSerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    effective_rate = serializers.SerializerMethodField()
    pauses = SubscriptionPauseSerializer(many=True, read_only=True)

    class Meta:
        model = Subscription
        fields = "__all__"

    def get_effective_rate(self, obj):
        return str(billing.effective_rate(obj))

    def validate(self, attrs):
        attrs = super().validate(attrs)
        schedule = attrs.get("schedule", getattr(self.instance, "schedule", None))
        weekdays = attrs.get("weekdays", getattr(self.instance, "weekdays", []))
        if schedule == Subscription.Schedule.WEEKDAYS:
            if not weekdays or any(d not in range(7) for d in weekdays):
                raise serializers.ValidationError({"weekdays": "Pick at least one weekday (0=Mon ... 6=Sun)."})
        end = attrs.get("end_date", getattr(self.instance, "end_date", None))
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        if end and start and end < start:
            raise serializers.ValidationError({"end_date": "End date must be after start date."})
        if attrs.get("quantity") is not None and attrs["quantity"] <= 0:
            raise serializers.ValidationError({"quantity": "Quantity must be more than zero."})
        return attrs


class SubscriptionViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "delivery"}
    write_roles = set()
    queryset = Subscription.objects.select_related("customer", "product").prefetch_related("pauses").order_by("customer__name")
    serializer_class = SubscriptionSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("customer"):
            qs = qs.filter(customer_id=self.request.query_params["customer"])
        return qs

    def perform_destroy(self, instance):
        if instance.deliveries.exists():
            raise serializers.ValidationError("This subscription has deliveries. Cancel it instead of deleting.")
        instance.delete()

    @action(detail=True, methods=["post"])
    def pause(self, request, pk=None):
        sub = self.get_object()
        try:
            start = date.fromisoformat(request.data.get("from_date"))
            end = date.fromisoformat(request.data.get("to_date"))
        except (TypeError, ValueError):
            return Response({"error": "from_date and to_date are required (YYYY-MM-DD)."}, status=400)
        if end < start:
            return Response({"error": "to_date must be after from_date."}, status=400)
        pause = SubscriptionPause.objects.create(
            subscription=sub, from_date=start, to_date=end, reason=request.data.get("reason", "")
        )
        # Remove pending, unbilled deliveries already generated for the paused days.
        sub.deliveries.filter(date__range=(start, end), status=Delivery.Status.PENDING, invoice__isnull=True).delete()
        billing.audit(request.user, "subscription.pause", sub, from_date=start, to_date=end)
        return Response(SubscriptionPauseSerializer(pause).data, status=201)

    @action(detail=True, methods=["post"])
    def resume(self, request, pk=None):
        sub = self.get_object()
        today = date.today()
        # End any pause that covers today so delivery restarts from tomorrow's sheet.
        sub.pauses.filter(from_date__lte=today, to_date__gte=today).update(to_date=today)
        sub.pauses.filter(from_date__gt=today).delete()
        if sub.status == Subscription.Status.PAUSED:
            sub.status = Subscription.Status.ACTIVE
            sub.save(update_fields=["status"])
        billing.audit(request.user, "subscription.resume", sub)
        return Response(self.get_serializer(sub).data)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        sub = self.get_object()
        sub.status = Subscription.Status.CANCELLED
        sub.end_date = sub.end_date or date.today()
        sub.save(update_fields=["status", "end_date"])
        sub.deliveries.filter(date__gt=date.today(), status=Delivery.Status.PENDING, invoice__isnull=True).delete()
        billing.audit(request.user, "subscription.cancel", sub)
        return Response(self.get_serializer(sub).data)


class InvoiceItemSerializer(TenantModelSerializer):
    class Meta:
        model = InvoiceItem
        fields = ["id", "product", "description", "quantity", "rate", "amount", "kind"]


class InvoiceSerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    items = InvoiceItemSerializer(many=True, read_only=True)
    paid = serializers.SerializerMethodField()
    due = serializers.SerializerMethodField()
    dairy_name = serializers.CharField(source="dairy.name", read_only=True)

    class Meta:
        model = Invoice
        fields = "__all__"

    def get_paid(self, obj):
        return str(billing.invoice_paid(obj))

    def get_due(self, obj):
        if obj.status == Invoice.Status.VOID:
            return "0.00"
        return str(billing.invoice_due(obj))


class InvoiceViewSet(TenantViewSetMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = Invoice.objects.select_related("customer").prefetch_related("items").order_by("-invoice_date", "-id")
    serializer_class = InvoiceSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("customer"):
            qs = qs.filter(customer_id=self.request.query_params["customer"])
        return qs

    @action(detail=False, methods=["post"])
    def generate(self, request):
        try:
            start = date.fromisoformat(request.data.get("period_start"))
            end = date.fromisoformat(request.data.get("period_end"))
        except (TypeError, ValueError):
            return Response({"error": "period_start and period_end are required (YYYY-MM-DD)."}, status=400)
        customer_id = request.data.get("customer")
        if customer_id:
            customer = get_object_or_404(Customer, pk=customer_id, dairy=request_dairy(request))
            try:
                invoice = billing.create_invoice(customer, start, end, request.user)
            except billing.BillingError as error:
                return Response({"error": str(error)}, status=400)
            return Response({"created": [InvoiceSerializer(invoice).data], "errors": []}, status=201)
        created, errors = billing.generate_invoices(request_dairy(request), start, end, request.user)
        return Response({"created": InvoiceSerializer(created, many=True).data, "errors": errors}, status=201)

    @action(detail=True, methods=["post"])
    def void(self, request, pk=None):
        try:
            invoice = billing.void_invoice(self.get_object(), (request.data.get("reason") or "").strip(), request.user)
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(InvoiceSerializer(invoice).data)


class PaymentSerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    allocated = serializers.SerializerMethodField()
    dairy_name = serializers.CharField(source="dairy.name", read_only=True)

    class Meta:
        model = Payment
        fields = "__all__"
        read_only_fields = ["status", "reverse_reason", "created_by", "created_at"]
        extra_kwargs = {
            "date": {"required": False},
            # Duplicates are handled by billing.record_payment, not the serializer.
            "reference": {"validators": []},
            "idempotency_key": {"validators": []},
        }

    def get_allocated(self, obj):
        return [{"invoice": a.invoice.number, "amount": str(a.amount)} for a in obj.allocations.select_related("invoice")]


class PaymentViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = Payment.objects.select_related("customer").order_by("-date", "-id")
    serializer_class = PaymentSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("customer"):
            qs = qs.filter(customer_id=self.request.query_params["customer"])
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        key = request.headers.get("Idempotency-Key") or data.get("idempotency_key")
        try:
            payment, created = billing.record_payment(
                data["customer"], data["amount"], data.get("method", Payment.Method.CASH), request.user,
                payment_date=data.get("date"), reference=data.get("reference"),
                idempotency_key=key, note=data.get("note", ""),
            )
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(PaymentSerializer(payment).data, status=201 if created else 200)

    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        try:
            payment = billing.reverse_payment(self.get_object(), (request.data.get("reason") or "").strip(), request.user)
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(PaymentSerializer(payment).data)


class RateRuleSerializer(TenantModelSerializer):
    vendor_name = serializers.CharField(source="vendor.name", read_only=True, default=None)

    class Meta:
        model = RateRule
        fields = "__all__"

    def validate(self, attrs):
        attrs = super().validate(attrs)
        method = attrs.get("method", getattr(self.instance, "method", None))
        slabs = attrs.get("slabs", getattr(self.instance, "slabs", []))
        if method == RateRule.Method.SLAB:
            if not isinstance(slabs, list) or not slabs:
                raise serializers.ValidationError({"slabs": "Add at least one slab row."})
            for row in slabs:
                if not isinstance(row, dict) or "rate" not in row:
                    raise serializers.ValidationError({"slabs": "Each slab needs fat_min, fat_max, snf_min and rate."})
        end = attrs.get("effective_to")
        start = attrs.get("effective_from", getattr(self.instance, "effective_from", None))
        if end and start and end < start:
            raise serializers.ValidationError({"effective_to": "Must be after effective from."})
        return attrs


class RateRuleViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "collection"}
    write_roles = set()
    queryset = RateRule.objects.select_related("vendor").order_by("-effective_from", "name")
    serializer_class = RateRuleSerializer

    def perform_create(self, serializer):
        rule = serializer.save(dairy=request_dairy(self.request))
        billing.audit(self.request.user, "rate_rule.create", rule, name=rule.name)

    def perform_update(self, serializer):
        old = RateRuleSerializer(serializer.instance).data
        rule = serializer.save()
        billing.audit(self.request.user, "rate_rule.update", rule, before=old)

    def perform_destroy(self, instance):
        # Keep rules that were used, so history stays explainable.
        if CollectionRecord.objects.filter(rate_rule=instance).exists():
            raise serializers.ValidationError("This rule was used for collections. Set an end date instead.")
        instance.delete()


class VendorPaymentSerializer(TenantModelSerializer):
    vendor_name = serializers.CharField(source="vendor.name", read_only=True)
    dairy_name = serializers.CharField(source="dairy.name", read_only=True)

    class Meta:
        model = VendorPayment
        fields = "__all__"
        read_only_fields = ["status", "reverse_reason", "created_by", "created_at"]
        extra_kwargs = {"date": {"required": False}}


class VendorPaymentViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = VendorPayment.objects.select_related("vendor").order_by("-date", "-id")
    serializer_class = VendorPaymentSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            payment = procurement.record_vendor_payment(
                d["vendor"], d["amount"], d.get("method", "cash"), request.user,
                kind=d.get("kind", "payment"), payment_date=d.get("date"), reference=d.get("reference", ""),
                note=d.get("note", ""), period_start=d.get("period_start"), period_end=d.get("period_end"),
            )
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(VendorPaymentSerializer(payment).data, status=201)

    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        try:
            payment = procurement.reverse_vendor_payment(
                self.get_object(), (request.data.get("reason") or "").strip(), request.user)
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(VendorPaymentSerializer(payment).data)


@api_view(["GET"])
@permission_classes([RolePermission])
def vendor_payables(request):
    return Response(procurement.payables(request_dairy(request)))


vendor_payables.cls.read_roles = {"accountant"}


class AuditLogSerializer(TenantModelSerializer):
    user_name = serializers.CharField(source="user.username", read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = "__all__"


class AuditLogViewSet(TenantViewSetMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = set()
    queryset = AuditLog.objects.select_related("user").all()
    serializer_class = AuditLogSerializer


@api_view(["GET"])
@permission_classes([RolePermission])
def outstanding_ageing(request):
    return Response(billing.ageing(request_dairy(request)))


outstanding_ageing.cls.read_roles = {"accountant"}


class ProductionBatchSerializer(TenantModelSerializer):
    input_product_name = serializers.CharField(source="input_product.name", read_only=True)
    output_product_name = serializers.CharField(source="output_product.name", read_only=True)
    input_unit = serializers.CharField(source="input_product.unit", read_only=True)
    output_unit = serializers.CharField(source="output_product.unit", read_only=True)
    operator_name = serializers.CharField(source="operator.username", read_only=True, default=None)
    yield_ratio = serializers.DecimalField(max_digits=8, decimal_places=4, read_only=True)

    class Meta:
        model = ProductionBatch
        fields = "__all__"
        read_only_fields = ["operator", "created_at"]
        extra_kwargs = {"batch_no": {"required": False, "allow_blank": True}, "date": {"required": False}}
        validators = []


class ProductionBatchViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    """Batches are posted once. A mistake is fixed with a stock adjustment, not by editing the batch."""

    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = set()
    queryset = ProductionBatch.objects.select_related("input_product", "output_product", "operator").order_by("-date", "-id")
    serializer_class = ProductionBatchSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        if data.get("date"):
            check_backdate(request, data["date"])
        dairy = request_dairy(request)
        if data.get("batch_no") and ProductionBatch.objects.filter(dairy=dairy, batch_no=data["batch_no"]).exists():
            return Response({"batch_no": ["This batch number is already used."]}, status=400)
        try:
            batch = inventory.create_batch(dairy, request.user, **data)
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(self.get_serializer(batch).data, status=201)


class StockCountSerializer(TenantModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    unit = serializers.CharField(source="product.unit", read_only=True)
    counted_by_name = serializers.CharField(source="counted_by.username", read_only=True, default=None)
    approved_by_name = serializers.CharField(source="approved_by.username", read_only=True, default=None)

    class Meta:
        model = StockCount
        fields = "__all__"
        read_only_fields = ["system_quantity", "variance", "status", "counted_by", "approved_by", "created_at"]
        extra_kwargs = {"date": {"required": False}}


class StockCountViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    """Anyone in stores can enter a count; only owner/manager can approve the difference."""

    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = StockCount.objects.select_related("product", "counted_by", "approved_by").order_by("-date", "-id")
    serializer_class = StockCountSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        if d["counted_quantity"] < 0:
            return Response({"counted_quantity": ["Count cannot be negative."]}, status=400)
        count = inventory.record_count(request_dairy(request), d["product"], d["counted_quantity"],
                                       d.get("reason", ""), request.user, d.get("date"))
        return Response(self.get_serializer(count).data, status=201)

    def _decide(self, request, approve):
        if get_role(request.user) not in FULL_ACCESS_ROLES:
            return Response({"error": "Only the owner or a manager can decide stock counts."}, status=403)
        count = self.get_object()
        reason = (request.data.get("reason") or "").strip()
        if reason and not count.reason:
            count.reason = reason
            count.save(update_fields=["reason"])
        try:
            count = inventory.decide_count(count, approve, request.user)
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(self.get_serializer(count).data)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._decide(request, True)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._decide(request, False)


def _period(request):
    try:
        end = date.fromisoformat(request.query_params.get("to") or date.today().isoformat())
        start = date.fromisoformat(request.query_params.get("from") or end.replace(day=1).isoformat())
    except ValueError:
        raise serializers.ValidationError({"date": "Use date format YYYY-MM-DD."})
    if start > end:
        raise serializers.ValidationError({"date": "From date must be before to date."})
    return start, end


@api_view(["GET"])
@permission_classes([RolePermission])
def stock_summary(request):
    start, end = _period(request)
    return Response({"from": start, "to": end, "rows": inventory.summary(request_dairy(request), start, end)})


stock_summary.cls.read_roles = {"accountant"}


@api_view(["GET"])
def my_notifications(request):
    """Latest notifications for the signed-in person, plus how many are unread."""
    # user_id from a real Django account only (Clerk users have no notification inbox).
    uid = request.user.pk if isinstance(getattr(request.user, "pk", None), int) else None
    mine = Notification.objects.filter(user_id=uid)
    rows = [
        {"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "link": n.link,
         "is_read": n.is_read, "created_at": n.created_at}
        for n in mine[:50]
    ]
    return Response({"unread": mine.filter(is_read=False).count(), "results": rows})


@api_view(["POST"])
def mark_notifications_read(request):
    ids = request.data.get("ids")
    uid = request.user.pk if isinstance(getattr(request.user, "pk", None), int) else None
    mine = Notification.objects.filter(user_id=uid, is_read=False)
    if ids:
        if not isinstance(ids, list) or not all(isinstance(i, int) for i in ids):
            return Response({"error": "ids must be a list of numbers."}, status=400)
        mine = mine.filter(pk__in=ids)
    return Response({"updated": mine.update(is_read=True)})


@api_view(["GET"])
@permission_classes([AllowAny])
def api_home(request):
    return Response({
        "message": "Shuddh Doodh Dairy API is running",
        "resources": [
            "customers", "vendors", "collections", "products",
            "deliveries", "stock-movements", "transactions",
            "team-members", "tasks", "subscriptions", "invoices",
            "payments", "audit-logs",
        ],
    })