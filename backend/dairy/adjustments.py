"""Credit notes, extra charges, late fees and refunds.

Like bills and payments they are posted once and only ever reversed with a reason.
- credit: reduces what the customer owes (against one bill, or the account).
- debit / late_fee: increases what the customer owes.
- refund: money returned to the customer out of an unused advance.
"""
from datetime import date, timedelta

from django.db import transaction
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from . import billing
from .billing import BillingError, ZERO, money
from .models import Adjustment, Customer, Invoice, LedgerEntry, Payment, PaymentAllocation
from .permissions import RolePermission
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy


def _number(dairy, kind):
    prefix = {"credit": "CN", "debit": "DN", "late_fee": "LF", "refund": "RF"}[kind]
    count = Adjustment.objects.filter(dairy=dairy, kind=kind).count() + 1
    return f"{prefix}-{count:05d}"


def _ledger(adjustment, reverse=False):
    owes_less = adjustment.kind == "credit"
    if reverse:
        owes_less = not owes_less
    label = dict(Adjustment.KINDS)[adjustment.kind]
    LedgerEntry.objects.create(
        dairy=adjustment.dairy, customer=adjustment.customer,
        date=date.today() if reverse else adjustment.date,
        entry_type=LedgerEntry.EntryType.ADJUSTMENT,
        credit=adjustment.amount if owes_less else ZERO,
        debit=ZERO if owes_less else adjustment.amount,
        invoice=adjustment.invoice,
        note=f"{label} {adjustment.number}{' reversed' if reverse else ''}: {adjustment.reason}"[:255],
    )


@transaction.atomic
def post(customer, kind, amount, reason, user=None, *, invoice=None, method="", day=None):
    customer = Customer.objects.select_for_update().get(pk=customer.pk)
    dairy = customer.dairy
    amount = money(amount)
    reason = (reason or "").strip()
    day = day or date.today()
    if kind not in dict(Adjustment.KINDS):
        raise BillingError("Unknown adjustment type.")
    if amount <= ZERO:
        raise BillingError("Amount must be more than zero.")
    if not reason:
        raise BillingError("A reason is required.")
    if invoice:
        invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
        if invoice.customer_id != customer.pk or invoice.status != Invoice.Status.POSTED:
            raise BillingError("Choose an active bill of this customer.")
    common = dict(dairy=dairy, customer=customer, kind=kind, reason=reason[:255], date=day,
                  created_by=user if getattr(user, "pk", None) else None)

    if kind == "refund":
        if method not in ("cash", "upi", "bank", "cheque"):
            raise BillingError("Choose how the money was returned.")
        if amount > billing.unallocated_advance(customer):
            raise BillingError("A refund cannot be more than the unused advance.")
        left, made = amount, []
        for payment in Payment.objects.filter(customer=customer, status=Payment.Status.POSTED).order_by("-date", "-id"):
            take = min(left, billing._unallocated(payment))
            if take <= ZERO:
                continue
            made.append(Adjustment.objects.create(
                **common, number=_number(dairy, kind), amount=take, payment=payment, method=method))
            _ledger(made[-1])
            billing.audit(user, "adjustment.refund", made[-1], amount=take, reason=reason)
            left -= take
            if left <= ZERO:
                break
        return made[0]

    if kind == "credit" and invoice and amount > money(invoice.subtotal - billing.invoice_credited(invoice)):
        raise BillingError("A credit note cannot be more than the bill.")
    adjustment = Adjustment.objects.create(
        **common, number=_number(dairy, kind), amount=amount, invoice=invoice)
    _ledger(adjustment)
    if kind == "credit" and invoice:
        # Money already applied above the new bill value goes back to being an advance.
        PaymentAllocation.objects.filter(invoice=invoice).delete()
        billing._allocate_unapplied_payments(customer)
    billing.audit(user, f"adjustment.{kind}", adjustment, amount=amount, reason=reason)
    return adjustment


@transaction.atomic
def reverse(adjustment, reason, user=None):
    reason = (reason or "").strip()
    if not reason:
        raise BillingError("A reason is required to reverse.")
    adjustment = Adjustment.objects.select_for_update().get(pk=adjustment.pk)
    if adjustment.status != "posted":
        raise BillingError("Already reversed.")
    adjustment.status, adjustment.reverse_reason = "reversed", reason[:255]
    adjustment.save(update_fields=["status", "reverse_reason"])
    _ledger(adjustment, reverse=True)
    billing._allocate_unapplied_payments(adjustment.customer)
    billing.audit(user, "adjustment.reverse", adjustment, reason=reason)
    return adjustment


def apply_late_fees(dairy, today=None):
    """One late fee per overdue bill, if the dairy has set a fee."""
    if not dairy.late_fee_amount or dairy.late_fee_amount <= ZERO:
        return 0
    cutoff = (today or date.today()) - timedelta(days=dairy.late_fee_after_days)
    made = 0
    for invoice in Invoice.objects.filter(dairy=dairy, status=Invoice.Status.POSTED, due_date__lt=cutoff):
        if billing.invoice_due(invoice) <= ZERO:
            continue
        if Adjustment.objects.filter(invoice=invoice, kind="late_fee").exists():  # also if reversed
            continue
        post(invoice.customer, "late_fee", dairy.late_fee_amount, f"Bill {invoice.number} paid late",
             invoice=invoice, day=today or date.today())
        made += 1
    return made


class AdjustmentSerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    invoice_number = serializers.CharField(source="invoice.number", read_only=True, default="")

    class Meta:
        model = Adjustment
        fields = "__all__"
        read_only_fields = ["number", "status", "reverse_reason", "created_by", "created_at", "payment"]
        extra_kwargs = {"date": {"required": False}}


class CreditNoteViewSet(TenantViewSetMixin, mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = Adjustment.objects.select_related("customer", "invoice").order_by("-date", "-id")
    serializer_class = AdjustmentSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        day = data.get("date")
        if day and day > date.today():
            return Response({"date": ["A future date is not allowed."]}, status=400)
        try:
            made = post(data["customer"], data["kind"], data["amount"], data.get("reason"), request.user,
                        invoice=data.get("invoice"), method=data.get("method", ""), day=day)
        except BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(self.get_serializer(made).data, status=201)

    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        try:
            done = reverse(self.get_object(), request.data.get("reason"), request.user)
        except BillingError as error:
            return Response({"error": str(error)}, status=400)
        return Response(self.get_serializer(done).data)
