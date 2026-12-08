"""Payment reminders for overdue bills, with a history so nobody is reminded twice in a week.

Only in-app notifications are sent. Customers without a login are listed in the history as
"no login" so staff can phone them; SMS/WhatsApp needs a provider.
"""
from datetime import date
from decimal import Decimal

from django.db import transaction
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from . import billing, notifications
from .models import Dairy, Invoice, PaymentReminder
from .permissions import RolePermission
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy



def _stage(dairy, invoice, today):
    """Which reminder is due today for this bill: before, due, overdue or none."""
    left = (invoice.due_date - today).days
    if left > 0:
        return "before" if left <= dairy.reminder_days_before else None
    if left == 0:
        return "due" if dairy.reminder_on_due_date else None
    return "overdue"


@transaction.atomic
def send_due(dairy, today=None, customers=None):
    """Send what is due today. ``customers`` limits a manual send to chosen ones."""
    today = today or date.today()
    Dairy.objects.select_for_update().get(pk=dairy.pk)  # two runs at once must not both send
    made = []
    bills = Invoice.objects.filter(dairy=dairy, status=Invoice.Status.POSTED)
    if customers:
        bills = bills.filter(customer_id__in=customers)
    for invoice in bills.select_related("customer").order_by("due_date", "id"):
        due = billing.invoice_due(invoice)
        stage = _stage(dairy, invoice, today)
        if not stage or due <= Decimal("0") or billing.customer_balance(invoice.customer) <= 0:
            continue
        history = PaymentReminder.objects.filter(invoice=invoice)
        if history.filter(sent_on__gte=today).exists():
            continue  # never twice on one day
        if stage != "overdue" and history.filter(stage=stage).exists():
            continue
        if stage == "overdue":
            last = history.filter(stage="overdue").order_by("-sent_on").first()
            if last and (not dairy.reminder_repeat_days
                         or (today - last.sent_on).days < dairy.reminder_repeat_days):
                continue
        users = notifications._users(dairy.pk, customer_id=invoice.customer_id)
        wording = {"before": "is due on", "due": "is due today,", "overdue": "was due on"}[stage]
        notifications.send(dairy.pk, users, "reminder",
                           f"Payment due: {notifications.rupees(due)}",
                           f"Bill {invoice.number} {wording} {invoice.due_date}.", "/my")
        made.append(PaymentReminder.objects.create(
            dairy=dairy, customer=invoice.customer, invoice=invoice, amount=due, sent_on=today,
            stage=stage, channel="in_app" if users else "no_login",
        ))
    return made


class PaymentReminderSerializer(TenantModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    phone = serializers.CharField(source="customer.phone", read_only=True)
    invoice_number = serializers.CharField(source="invoice.number", read_only=True)

    class Meta:
        model = PaymentReminder
        fields = "__all__"


class PaymentReminderViewSet(TenantViewSetMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = {"accountant"}
    queryset = PaymentReminder.objects.select_related("customer", "invoice").order_by("-sent_on", "-id")
    serializer_class = PaymentReminderSerializer

    @action(detail=False, methods=["post"])
    def send(self, request):
        chosen = request.data.get("customers") or None
        if chosen is not None and not (isinstance(chosen, list) and all(str(c).isdigit() for c in chosen)):
            return Response({"error": "customers must be a list of ids."}, status=400)
        made = send_due(request_dairy(request), customers=chosen)
        return Response({"sent": len(made), "without_login": sum(r.channel == "no_login" for r in made)})
