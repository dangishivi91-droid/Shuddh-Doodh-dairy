"""Payment reminders for overdue bills, with a history so nobody is reminded twice in a week.

Only in-app notifications are sent. Customers without a login are listed in the history as
"no login" so staff can phone them; SMS/WhatsApp needs a provider.
"""
from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from . import billing, notifications
from .models import Dairy, Invoice, PaymentReminder
from .permissions import RolePermission
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy

GAP_DAYS = 7


@transaction.atomic
def send_due(dairy, today=None):
    today = today or date.today()
    Dairy.objects.select_for_update().get(pk=dairy.pk)  # two runs at once must not both send
    recent = set(PaymentReminder.objects.filter(
        dairy=dairy, sent_on__gt=today - timedelta(days=GAP_DAYS)).values_list("invoice_id", flat=True))
    made = []
    overdue = Invoice.objects.filter(dairy=dairy, status=Invoice.Status.POSTED, due_date__lt=today)
    for invoice in overdue.select_related("customer").order_by("due_date", "id"):
        due = billing.money(invoice.subtotal - billing.invoice_paid(invoice))
        if invoice.pk in recent or due <= Decimal("0") or billing.customer_balance(invoice.customer) <= 0:
            continue
        users = notifications._users(dairy.pk, customer_id=invoice.customer_id)
        notifications.send(dairy.pk, users, "reminder",
                           f"Payment due: {notifications.rupees(due)}",
                           f"Bill {invoice.number} was due on {invoice.due_date}.", "/my")
        made.append(PaymentReminder.objects.create(
            dairy=dairy, customer=invoice.customer, invoice=invoice, amount=due, sent_on=today,
            channel="in_app" if users else "no_login",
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
        made = send_due(request_dairy(request))
        return Response({"sent": len(made), "without_login": sum(r.channel == "no_login" for r in made)})
