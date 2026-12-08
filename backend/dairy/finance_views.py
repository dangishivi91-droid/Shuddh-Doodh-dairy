from datetime import date

from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from . import billing, finance, reports
from .files import check_upload, download
from .models import Account, DailyClosing, Expense, ExpenseCategory
from .permissions import FULL_ACCESS_ROLES, RolePermission, get_role
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy
from .views import _period, check_backdate

DEFAULT_CATEGORIES = [
    "Electricity", "Salary", "Transport", "Fuel", "Rent", "Packaging", "Maintenance", "Equipment", "Other",
]


def _user(request):
    return request.user if isinstance(getattr(request.user, "pk", None), int) else None


class ExpenseCategorySerializer(TenantModelSerializer):
    class Meta:
        model = ExpenseCategory
        fields = "__all__"
        validators = []

    def validate_name(self, value):
        dairy = request_dairy(self.context["request"])
        clash = ExpenseCategory.objects.filter(dairy=dairy, name__iexact=value.strip())
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("This category already exists.")
        return value.strip()


class ExpenseCategoryViewSet(TenantViewSetMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                             viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = ExpenseCategory.objects.all()
    serializer_class = ExpenseCategorySerializer
    pagination_class = None

    def list(self, request, *args, **kwargs):
        dairy = request_dairy(request)
        if not ExpenseCategory.objects.filter(dairy=dairy).exists():
            ExpenseCategory.objects.bulk_create(
                [ExpenseCategory(dairy=dairy, name=n) for n in DEFAULT_CATEGORIES], ignore_conflicts=True)
        return super().list(request, *args, **kwargs)


class ExpenseSerializer(TenantModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    attachment = serializers.FileField(write_only=True, required=False)
    has_attachment = serializers.SerializerMethodField()

    class Meta:
        model = Expense
        fields = "__all__"
        read_only_fields = ["status", "void_reason", "created_by", "created_at"]

    def get_has_attachment(self, obj):
        return bool(obj.attachment)

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError("Amount must be more than zero.")
        return value

    def validate_attachment(self, value):
        return check_upload(value)


class ExpenseViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    """Posted expenses are never edited or deleted; a wrong one is voided with a reason."""

    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = Expense.objects.select_related("category").order_by("-date", "-id")
    serializer_class = ExpenseSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def perform_create(self, serializer):
        check_backdate(self.request, serializer.validated_data["date"])
        expense = serializer.save(dairy=request_dairy(self.request), created_by=_user(self.request))
        billing.audit(self.request.user, "expense.create", expense, amount=expense.amount,
                      category=expense.category.name)

    @action(detail=True, methods=["post"])
    def void(self, request, pk=None):
        expense = self.get_object()
        reason = (request.data.get("reason") or "").strip()
        if not reason:
            return Response({"error": "Give a reason for voiding."}, status=400)
        if expense.status != "posted":
            return Response({"error": "Already void."}, status=400)
        expense.status, expense.void_reason = "void", reason[:255]
        expense.save(update_fields=["status", "void_reason"])
        billing.audit(request.user, "expense.void", expense, reason=reason)
        return Response(self.get_serializer(expense).data)

    @action(detail=True, methods=["get"])
    def attachment(self, request, pk=None):
        expense = self.get_object()
        return download(expense.attachment, f"expense-{expense.pk}")


@api_view(["GET", "PUT"])
@permission_classes([RolePermission])
def accounts(request):
    """Opening balance per money account. Only owner/manager may change it."""
    dairy = request_dairy(request)
    if request.method == "PUT":
        if get_role(request.user) not in FULL_ACCESS_ROLES:
            return Response({"error": "Only the owner or a manager can set opening balances."}, status=403)
        for kind in finance.KINDS:
            if kind in request.data:
                try:
                    value = billing.money(str(request.data[kind]))
                except ArithmeticError:
                    return Response({"error": f"{kind} is not a number."}, status=400)
                account, _ = Account.objects.update_or_create(
                    dairy=dairy, kind=kind, defaults={"opening_balance": value})
                billing.audit(request.user, "account.opening", account, kind=kind, amount=value)
    opening = dict(Account.objects.filter(dairy=dairy).values_list("kind", "opening_balance"))
    balances = finance.account_balances(dairy, date.today())
    return Response([
        {"kind": k, "opening_balance": str(opening.get(k, billing.money(0))), "balance": str(balances[k])}
        for k in finance.KINDS
    ])


accounts.cls.read_roles = {"accountant"}
accounts.cls.write_roles = {"accountant"}


@api_view(["GET"])
@permission_classes([RolePermission])
def finance_overview(request):
    start, end = _period(request)
    return Response(finance.overview(request_dairy(request), start, end))


finance_overview.cls.read_roles = {"accountant"}


@api_view(["GET"])
@permission_classes([RolePermission])
def dashboard_series(request):
    start, end = _period(request)
    if (end - start).days > 366:
        return Response({"error": "Choose at most one year."}, status=400)
    return Response({"from": start, "to": end, "days": finance.daily_series(request_dairy(request), start, end)})


dashboard_series.cls.read_roles = {"accountant"}


def _closing_row(closing, with_changes=False):
    row = {
        "id": closing.id, "date": closing.date, "revision": closing.revision, "counted": closing.counted,
        "notes": closing.notes, "created_at": closing.created_at, "snapshot": closing.snapshot,
        "closed_by": closing.closed_by.username if closing.closed_by else None,
    }
    if with_changes:
        row["changes_after_close"] = finance.changes_since(closing)
    return row


@api_view(["GET", "POST"])
@permission_classes([RolePermission])
def daily_closing(request):
    """GET ?date= shows the live figures and any saved closing; POST closes the day."""
    dairy = request_dairy(request)
    raw = (request.data.get("date") if request.method == "POST" else request.query_params.get("date"))
    try:
        day = date.fromisoformat(raw) if raw else date.today()
    except (TypeError, ValueError):
        raise serializers.ValidationError({"date": "Use date format YYYY-MM-DD."})
    if request.method == "POST":
        counted = request.data.get("counted") or {}
        if not isinstance(counted, dict):
            return Response({"error": "counted must list cash, upi, bank."}, status=400)
        if DailyClosing.objects.filter(dairy=dairy, date=day).exists() \
                and get_role(request.user) not in FULL_ACCESS_ROLES:
            return Response({"error": "Only the owner or a manager can close a day again."}, status=403)
        try:
            closing = finance.close_day(dairy, day, counted, str(request.data.get("notes") or "")[:500],
                                        _user(request))
        except billing.BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(_closing_row(closing), status=201)
    closing = DailyClosing.objects.filter(dairy=dairy, date=day).order_by("-revision").first()
    history = DailyClosing.objects.filter(dairy=dairy).order_by("-date", "-revision")[:30]
    return Response({
        "live": finance.closing_summary(dairy, day),
        "closing": _closing_row(closing, with_changes=True) if closing else None,
        "history": [{"date": c.date, "revision": c.revision, "notes": c.notes,
                     "variance": c.snapshot.get("money_variance", {})} for c in history],
    })


daily_closing.cls.read_roles = {"accountant"}
daily_closing.cls.write_roles = {"accountant"}


@api_view(["GET"])
@permission_classes([RolePermission])
def report_list(request):
    return Response([{"key": k, "group": g, "name": n} for k, (g, n, _) in reports.REPORTS.items()])


report_list.cls.read_roles = {"accountant"}


@api_view(["GET"])
@permission_classes([RolePermission])
def report(request, key):
    if key not in reports.REPORTS:
        return Response({"error": "Unknown report."}, status=404)
    start, end = _period(request)
    if (end - start).days > 366:
        return Response({"error": "Choose at most one year."}, status=400)
    return Response(reports.REPORTS[key][2](request_dairy(request), start, end))


report.cls.read_roles = {"accountant"}
