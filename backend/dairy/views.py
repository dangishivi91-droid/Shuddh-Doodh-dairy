
from datetime import date

from django.shortcuts import get_object_or_404
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import billing
from .models import (
    AuditLog,
    Invoice,
    InvoiceItem,
    Payment,
    Subscription,
    SubscriptionPause,
    CollectionRecord,
    Customer,
    Delivery,
    FinanceTransaction,
    Product,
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


class VendorSerializer(TenantModelSerializer):
    class Meta:
        model = Vendor
        fields = "__all__"


class CollectionRecordSerializer(TenantModelSerializer):
    vendor_name = serializers.CharField(source="vendor.name", read_only=True)

    class Meta:
        model = CollectionRecord
        fields = "__all__"


class ProductSerializer(TenantModelSerializer):
    class Meta:
        model = Product
        fields = "__all__"


class DeliverySerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    invoice_number = serializers.CharField(source="invoice.number", read_only=True, default=None)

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
            validated_data["rate"] = validated_data["product"].sale_rate
        validated_data.setdefault("planned_quantity", validated_data.get("quantity") or 0)
        return super().create(validated_data)


class StockMovementSerializer(TenantModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)

    class Meta:
        model = StockMovement
        fields = "__all__"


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


class CollectionRecordViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant", "collection"}
    write_roles = {"collection"}
    queryset = CollectionRecord.objects.select_related("vendor").all().order_by("-date")
    serializer_class = CollectionRecordSerializer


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
    queryset = Delivery.objects.select_related("customer", "product", "invoice").all().order_by("-date", "route", "customer__name")
    serializer_class = DeliverySerializer

    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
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

    def perform_update(self, serializer):
        serializer.save(delivered_by=self.request.user if getattr(self.request.user, "pk", None) else None)

    def perform_destroy(self, instance):
        if instance.invoice_id:
            raise serializers.ValidationError("A billed delivery cannot be deleted.")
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
        updated = self.get_queryset().filter(pk__in=ids, invoice__isnull=True).update(
            status=new_status,
            delivered_by=request.user if getattr(request.user, "pk", None) else None,
        )
        return Response({"updated": updated})


class StockMovementViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = set()
    queryset = StockMovement.objects.select_related("product").all().order_by("-date")
    serializer_class = StockMovementSerializer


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
        fields = ["id", "product", "description", "quantity", "rate", "amount"]


class InvoiceSerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    items = InvoiceItemSerializer(many=True, read_only=True)
    paid = serializers.SerializerMethodField()
    due = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = "__all__"

    def get_paid(self, obj):
        return str(billing.invoice_paid(obj))

    def get_due(self, obj):
        if obj.status == Invoice.Status.VOID:
            return "0.00"
        return str(billing.money(obj.subtotal - billing.invoice_paid(obj)))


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