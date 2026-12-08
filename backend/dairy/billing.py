"""Business operations for subscriptions, deliveries, invoices, payments and ledger.

Every money-changing operation runs inside a database transaction and writes
an append-only LedgerEntry plus an AuditLog row. Posted invoices and payments
are never deleted: they are voided / reversed with a reason.
"""
from collections import defaultdict
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q, Sum

from .models import (
    AuditLog,
    Customer,
    Delivery,
    Invoice,
    InvoiceItem,
    LedgerEntry,
    Payment,
    PaymentAllocation,
    PriceRule,
    Subscription,
)

ZERO = Decimal("0")
PAYMENT_DUE_DAYS = 10


class BillingError(Exception):
    pass


def money(value):
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def audit(user, action, obj, **details):
    AuditLog.objects.create(
        dairy_id=getattr(obj, "dairy_id", None),
        user=user if getattr(user, "pk", None) else None,
        action=action,
        object_type=obj.__class__.__name__,
        object_id=str(obj.pk),
        details={k: str(v) for k, v in details.items()},
    )
    from .notifications import from_audit  # local import: notifications imports billing's models

    from_audit(action, obj, details)


# ---------------------------------------------------------------- schedules

def runs_on(subscription, day):
    """True if the subscription is due on ``day`` (ignoring pauses)."""
    if subscription.status == Subscription.Status.CANCELLED:
        return False
    if day < subscription.start_date:
        return False
    if subscription.end_date and day > subscription.end_date:
        return False
    schedule = subscription.schedule
    if schedule == Subscription.Schedule.DAILY:
        return True
    if schedule == Subscription.Schedule.MON_SAT:
        return day.weekday() != 6
    if schedule == Subscription.Schedule.WEEKDAYS:
        return day.weekday() in (subscription.weekdays or [])
    if schedule == Subscription.Schedule.ALTERNATE:
        return (day - subscription.start_date).days % 2 == 0
    return False


def is_paused(subscription, day):
    return subscription.pauses.filter(from_date__lte=day, to_date__gte=day).exists()


def price_for(product, customer, day=None, quantity=None):
    """Selling rate on a day: customer rule, then route, then area, then the product price.

    Within the same level a bigger minimum quantity, then a newer start date, wins.
    """
    day = day or date.today()
    rules = PriceRule.objects.filter(product=product, is_active=True, effective_from__lte=day).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gte=day))
    best = None
    for rule in rules:
        if rule.customer_id and rule.customer_id != customer.id:
            continue
        if rule.route and rule.route.lower() != (customer.route or "").lower():
            continue
        if rule.area and rule.area.lower() != (customer.area or "").lower():
            continue
        if rule.min_quantity and (quantity is None or quantity < rule.min_quantity):
            continue
        score = (bool(rule.customer_id), bool(rule.route), bool(rule.area), rule.min_quantity,
                 rule.effective_from, rule.id)
        if best is None or score > best[0]:
            best = (score, rule.rate)
    return best[1] if best else product.sale_rate


def effective_rate(subscription, day=None):
    if subscription.rate is not None:
        return subscription.rate
    return price_for(subscription.product, subscription.customer, day, subscription.quantity)


@transaction.atomic
def generate_deliveries(day, dairy, user=None):
    """Create the day's delivery sheet from active subscriptions.

    Safe to run more than once: one row per subscription per day.
    Returns (created, skipped_paused).
    """
    created = paused = 0
    subs = Subscription.objects.select_related("customer", "product").filter(
        dairy=dairy,
        status__in=[Subscription.Status.ACTIVE, Subscription.Status.PAUSED],
        customer__is_active=True,
    )
    for sub in subs:
        if not runs_on(sub, day):
            continue
        if sub.status == Subscription.Status.PAUSED or is_paused(sub, day):
            paused += 1
            continue
        _, was_created = Delivery.objects.get_or_create(
            subscription=sub,
            date=day,
            defaults={
                "dairy": sub.dairy,
                "customer": sub.customer,
                "product": sub.product,
                "planned_quantity": sub.quantity,
                "quantity": sub.quantity,
                "rate": effective_rate(sub, day),
                "area": sub.customer.area,
                "route": sub.customer.route,
                "status": Delivery.Status.PENDING,
            },
        )
        created += int(was_created)
    return created, paused


# ------------------------------------------------------------------ ledger

def customer_balance(customer, before=None):
    """Outstanding amount (positive = customer owes the dairy)."""
    entries = LedgerEntry.objects.filter(customer=customer)
    if before:
        entries = entries.filter(date__lt=before)
    totals = entries.aggregate(d=Sum("debit"), c=Sum("credit"))
    return money(customer.opening_balance + (totals["d"] or ZERO) - (totals["c"] or ZERO))


def ledger_rows(customer):
    balance = money(customer.opening_balance)
    rows = [{
        "date": None, "entry_type": "opening", "description": "Opening balance",
        "debit": "0.00", "credit": "0.00", "balance": str(balance),
    }]
    for entry in LedgerEntry.objects.filter(customer=customer).select_related("invoice", "payment"):
        balance = money(balance + entry.debit - entry.credit)
        source = entry.invoice.number if entry.invoice else (
            f"Payment #{entry.payment_id}" if entry.payment_id else "")
        rows.append({
            "id": entry.id,
            "date": entry.date,
            "entry_type": entry.entry_type,
            "description": entry.note or source,
            "source": source,
            "debit": str(entry.debit),
            "credit": str(entry.credit),
            "balance": str(balance),
        })
    return rows


# ---------------------------------------------------------------- invoices

def _next_invoice_number(dairy, invoice_date):
    prefix = f"{dairy.invoice_prefix or 'INV'}-{invoice_date:%Y%m}-"
    last = Invoice.objects.select_for_update().filter(
        dairy=dairy, number__startswith=prefix).order_by("-number").first()
    seq = int(last.number.rsplit("-", 1)[1]) + 1 if last else 1
    return f"{prefix}{seq:04d}"


@transaction.atomic
def create_invoice(customer, period_start, period_end, user=None, invoice_date=None):
    """Bill the customer's actually-delivered, not-yet-billed items in the period."""
    if period_end < period_start:
        raise BillingError("Period end must be after period start.")
    customer = Customer.objects.select_for_update().get(pk=customer.pk)
    deliveries = list(
        Delivery.objects.select_for_update().select_related("product").filter(
            customer=customer,
            date__range=(period_start, period_end),
            status__in=Delivery.BILLABLE,
            invoice__isnull=True,
        )
    )
    if not deliveries:
        raise BillingError(f"No unbilled deliveries for {customer.name} in this period.")

    invoice_date = invoice_date or date.today()
    previous_balance = customer_balance(customer)

    grouped = defaultdict(lambda: ZERO)
    products = {}
    for d in deliveries:
        rate = d.rate if d.rate is not None else d.product.sale_rate
        key = (d.product_id, rate, d.status == Delivery.Status.EXTRA)
        grouped[key] += d.quantity
        products[d.product_id] = d.product

    dairy = customer.dairy
    invoice = Invoice.objects.create(
        dairy=dairy,
        number=_next_invoice_number(dairy, invoice_date),
        customer=customer,
        period_start=period_start,
        period_end=period_end,
        invoice_date=invoice_date,
        due_date=invoice_date + timedelta(days=dairy.payment_due_days or PAYMENT_DUE_DAYS),
        previous_balance=previous_balance,
        created_by=user if getattr(user, "pk", None) else None,
    )
    subtotal = tax = ZERO
    keep = (Decimal("100") - customer.discount_percent) / Decimal("100")
    for (product_id, rate, extra), qty in grouped.items():
        amount = money(qty * rate)
        subtotal += amount
        if dairy.tax_enabled:
            tax += amount * keep * products[product_id].tax_percent / Decimal("100")
        InvoiceItem.objects.create(
            invoice=invoice,
            product=products[product_id],
            description=f"{products[product_id].name}{' (extra)' if extra else ''}",
            quantity=qty,
            rate=rate,
            amount=amount,
        )
    extras = []
    if customer.discount_percent:
        extras.append(("discount", f"Discount {customer.discount_percent}%",
                       -money(subtotal * customer.discount_percent / Decimal("100"))))
    if money(tax):
        extras.append(("tax", "Tax", money(tax)))
    for kind, description, amount in extras:
        InvoiceItem.objects.create(invoice=invoice, kind=kind, description=description,
                                   quantity=Decimal("1"), rate=amount, amount=amount)
        subtotal += amount
    invoice.subtotal = money(subtotal)
    invoice.net_payable = money(previous_balance + subtotal)
    invoice.save(update_fields=["subtotal", "net_payable"])
    Delivery.objects.filter(pk__in=[d.pk for d in deliveries]).update(invoice=invoice)
    LedgerEntry.objects.create(
        dairy=customer.dairy, customer=customer, date=invoice_date, entry_type=LedgerEntry.EntryType.INVOICE,
        debit=invoice.subtotal, invoice=invoice,
        note=f"Bill {invoice.number} ({period_start:%d %b} - {period_end:%d %b %Y})",
    )
    audit(user, "invoice.create", invoice, number=invoice.number, amount=invoice.subtotal)
    # Apply any advance the customer already paid.
    _allocate_unapplied_payments(customer)
    return invoice


def cycle_period(cycle, day):
    """The period that is ready to bill on `day` for a billing cycle, or None."""
    yesterday = day - timedelta(days=1)
    if cycle == "weekly":
        return (day - timedelta(days=7), yesterday) if day.weekday() == 0 else None
    if cycle == "fortnightly":
        if day.day == 16:
            return day.replace(day=1), yesterday
        return (yesterday.replace(day=16), yesterday) if day.day == 1 else None
    return (yesterday.replace(day=1), yesterday) if day.day == 1 else None


def generate_invoices(dairy, period_start, period_end, user=None, cycle=None):
    """Create invoices for every customer of the dairy that has unbilled deliveries."""
    customer_ids = Delivery.objects.filter(
        dairy=dairy,
        date__range=(period_start, period_end),
        status__in=Delivery.BILLABLE,
        invoice__isnull=True,
    ).values_list("customer_id", flat=True).distinct()
    created, errors = [], []
    customers = Customer.objects.filter(dairy=dairy, pk__in=customer_ids)
    if cycle:
        customers = customers.filter(billing_cycle=cycle)
    for customer in customers:
        try:
            created.append(create_invoice(customer, period_start, period_end, user))
        except BillingError as error:
            errors.append(str(error))
    return created, errors


@transaction.atomic
def void_invoice(invoice, reason, user=None):
    if not reason:
        raise BillingError("A reason is required to void a bill.")
    invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
    if invoice.status == Invoice.Status.VOID:
        raise BillingError("This bill is already void.")
    if invoice.adjustments.filter(status="posted").exists():
        raise BillingError("Reverse the credit notes and late fees on this bill first.")
    # Money already applied to this bill goes back to being an advance.
    PaymentAllocation.objects.filter(invoice=invoice).delete()
    invoice.status = Invoice.Status.VOID
    invoice.void_reason = reason
    invoice.save(update_fields=["status", "void_reason"])
    Delivery.objects.filter(invoice=invoice).update(invoice=None)
    LedgerEntry.objects.create(
        dairy=invoice.dairy, customer=invoice.customer, date=date.today(), entry_type=LedgerEntry.EntryType.INVOICE_VOID,
        credit=invoice.subtotal, invoice=invoice, note=f"Bill {invoice.number} void: {reason}",
    )
    audit(user, "invoice.void", invoice, reason=reason)
    _allocate_unapplied_payments(invoice.customer)
    return invoice


def invoice_paid(invoice):
    return money(invoice.allocations.aggregate(s=Sum("amount"))["s"] or ZERO)


def invoice_credited(invoice):
    rows = invoice.adjustments.filter(kind="credit", status="posted")
    return money(rows.aggregate(s=Sum("amount"))["s"] or ZERO)


def invoice_due(invoice):
    """Still to be paid on a bill after payments and credit notes."""
    return max(money(invoice.subtotal - invoice_paid(invoice) - invoice_credited(invoice)), money(ZERO))


# ---------------------------------------------------------------- payments

def _unallocated(payment):
    used = payment.allocations.aggregate(s=Sum("amount"))["s"] or ZERO
    refunded = payment.refunds.filter(status="posted").aggregate(s=Sum("amount"))["s"] or ZERO
    return money(payment.amount - used - refunded)


def _allocate_unapplied_payments(customer):
    """Apply unallocated payment money to the oldest unpaid bills first."""
    open_invoices = [
        inv for inv in Invoice.objects.filter(
            customer=customer, status=Invoice.Status.POSTED
        ).order_by("invoice_date", "id")
        if invoice_due(inv) > ZERO
    ]
    payments = Payment.objects.filter(customer=customer, status=Payment.Status.POSTED).order_by("date", "id")
    for payment in payments:
        free = _unallocated(payment)
        for inv in open_invoices:
            if free <= ZERO:
                break
            due = invoice_due(inv)
            if due <= ZERO:
                continue
            take = min(due, free)
            PaymentAllocation.objects.create(payment=payment, invoice=inv, amount=take)
            free -= take


def record_payment(customer, amount, method, user=None, *, payment_date=None,
                   reference=None, idempotency_key=None, note=""):
    """Post a customer payment. Repeating the same idempotency key returns the
    original payment instead of posting it twice."""
    amount = money(amount)
    if amount <= ZERO:
        raise BillingError("Payment amount must be more than zero.")
    reference = (reference or "").strip() or None
    idempotency_key = (idempotency_key or "").strip() or None
    if idempotency_key:
        existing = Payment.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, False
    if reference and Payment.objects.filter(dairy=customer.dairy, reference=reference).exists():
        raise BillingError("A payment with this reference number is already recorded.")
    try:
        with transaction.atomic():
            payment = Payment.objects.create(
                dairy=customer.dairy,
                customer=customer,
                date=payment_date or date.today(),
                amount=amount,
                method=method,
                reference=reference,
                idempotency_key=idempotency_key,
                note=note,
                created_by=user if getattr(user, "pk", None) else None,
            )
            LedgerEntry.objects.create(
                dairy=customer.dairy, customer=customer, date=payment.date, entry_type=LedgerEntry.EntryType.PAYMENT,
                credit=amount, payment=payment,
                note=f"Payment ({payment.get_method_display()}){' ' + reference if reference else ''}",
            )
            _allocate_unapplied_payments(customer)
            audit(user, "payment.create", payment, amount=amount, method=method)
    except IntegrityError:
        existing = idempotency_key and Payment.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, False
        raise BillingError("This payment was already recorded.")
    return payment, True


@transaction.atomic
def reverse_payment(payment, reason, user=None):
    if not reason:
        raise BillingError("A reason is required to reverse a payment.")
    payment = Payment.objects.select_for_update().get(pk=payment.pk)
    if payment.status == Payment.Status.REVERSED:
        raise BillingError("This payment is already reversed.")
    if payment.refunds.filter(status="posted").exists():
        raise BillingError("Money from this payment was refunded. Reverse the refund first.")
    payment.allocations.all().delete()
    payment.status = Payment.Status.REVERSED
    payment.reverse_reason = reason
    payment.save(update_fields=["status", "reverse_reason"])
    LedgerEntry.objects.create(
        dairy=payment.dairy, customer=payment.customer, date=date.today(),
        entry_type=LedgerEntry.EntryType.PAYMENT_REVERSAL,
        debit=payment.amount, payment=payment, note=f"Payment reversed: {reason}",
    )
    audit(user, "payment.reverse", payment, reason=reason)
    _allocate_unapplied_payments(payment.customer)
    return payment


def unallocated_advance(customer):
    total = ZERO
    for payment in Payment.objects.filter(customer=customer, status=Payment.Status.POSTED):
        total += _unallocated(payment)
    # Extra charges and late fees not covered by a bill use up the advance first.
    charges = customer.adjustments.filter(kind__in=["debit", "late_fee"], status="posted")
    total -= charges.aggregate(s=Sum("amount"))["s"] or ZERO
    return money(max(total, ZERO))


def ageing(dairy, today=None):
    """Outstanding per customer split by how old the unpaid bills are."""
    today = today or date.today()
    rows = []
    for customer in Customer.objects.filter(dairy=dairy).order_by("name"):
        buckets = {"0_30": ZERO, "31_60": ZERO, "61_90": ZERO, "90_plus": ZERO}
        for inv in Invoice.objects.filter(customer=customer, status=Invoice.Status.POSTED):
            due = invoice_due(inv)
            if due <= ZERO:
                continue
            days = (today - inv.invoice_date).days
            key = "0_30" if days <= 30 else "31_60" if days <= 60 else "61_90" if days <= 90 else "90_plus"
            buckets[key] += due
        balance = customer_balance(customer)
        if balance != ZERO or any(buckets.values()):
            rows.append({
                "customer_id": customer.id, "customer": customer.name, "phone": customer.phone,
                "balance": str(balance), **{k: str(money(v)) for k, v in buckets.items()},
            })
    return rows

