"""Milk procurement: rate rules, collection posting, vendor ledger and payments.

Amounts are calculated once, when the collection is saved, and stored on the
record together with the rule that was used. Changing a rule later never
changes past collections. Corrections post the difference to the ledger.
"""
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Avg, Q, Sum

from .billing import BillingError, audit
from .models import CollectionRecord, RateRule, Vendor, VendorLedgerEntry, VendorPayment

ZERO = Decimal("0")


def money(value):
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def find_rule(dairy, vendor, milk_type, day):
    rules = RateRule.objects.filter(
        dairy=dairy, is_active=True, effective_from__lte=day,
    ).filter(Q(effective_to__isnull=True) | Q(effective_to__gte=day))
    rules = rules.filter(Q(vendor=vendor) | Q(vendor__isnull=True))
    rules = rules.filter(Q(milk_type__iexact=milk_type or "") | Q(milk_type=""))

    def specificity(rule):
        return (rule.vendor_id is not None, bool(rule.milk_type), rule.effective_from, rule.id)

    candidates = list(rules)
    return max(candidates, key=specificity) if candidates else None


def rate_from_rule(rule, fat, snf):
    fat, snf = Decimal(fat or 0), Decimal(snf or 0)
    if rule.method == RateRule.Method.FIXED:
        return Decimal(rule.fixed_rate)
    if rule.method == RateRule.Method.FAT:
        return fat * rule.fat_rate
    if rule.method == RateRule.Method.FAT_SNF:
        return fat * rule.fat_rate + snf * rule.snf_rate
    if rule.method == RateRule.Method.SLAB:
        for slab in rule.slabs or []:
            fat_min = Decimal(str(slab.get("fat_min", 0)))
            fat_max = Decimal(str(slab.get("fat_max", 99)))
            snf_min = Decimal(str(slab.get("snf_min", 0)))
            if fat_min <= fat <= fat_max and snf >= snf_min:
                return Decimal(str(slab.get("rate", 0)))
        return ZERO
    return ZERO


def quote(dairy, vendor, milk_type, day, quantity, fat, snf, result="Passed", manual_rate=None):
    """Work out rate, gross, deduction, bonus and net for one intake."""
    quantity = Decimal(quantity or 0)
    rule = find_rule(dairy, vendor, milk_type, day)
    if manual_rate is not None and Decimal(manual_rate) > 0:
        rate, source = Decimal(manual_rate), "manual"
    elif rule:
        rate, source = rate_from_rule(rule, fat, snf), "rule"
    else:
        rate, source = ZERO, "none"
    rate = money(rate)
    gross = money(quantity * rate)
    deduction = bonus = ZERO
    if rule and source == "rule":
        below = Decimal(fat or 0) < rule.min_fat or Decimal(snf or 0) < rule.min_snf
        if below:
            deduction = money(quantity * rule.deduction_per_litre)
        else:
            bonus = money(quantity * rule.bonus_per_litre)
    if result == CollectionRecord.QualityResult.REJECTED:
        # Rejected milk is recorded but not paid for.
        gross = deduction = bonus = ZERO
    net = money(max(gross - deduction + bonus, ZERO))
    return {
        "rate": rate, "gross": gross, "deduction": deduction, "bonus": bonus, "net": net,
        "rule": rule, "source": source,
    }


def apply_quote(record, q):
    record.rate_per_litre = q["rate"]
    record.gross_amount = q["gross"]
    record.deduction = q["deduction"]
    record.bonus = q["bonus"]
    record.net_amount = q["net"]
    record.rate_rule = q["rule"]
    record.rate_source = q["source"]


@transaction.atomic
def post_collection(record, user=None):
    """Record already has amounts; write its vendor ledger credit."""
    if record.net_amount:
        VendorLedgerEntry.objects.create(
            dairy=record.dairy, vendor=record.vendor, date=record.date,
            entry_type=VendorLedgerEntry.EntryType.COLLECTION, payable=record.net_amount,
            collection=record, note=f"{record.shift} {record.milk_type} {record.quantity} {record.unit}",
        )
    audit(user, "collection.create", record, net=record.net_amount, source=record.rate_source)


@transaction.atomic
def post_correction(record, old_values, reason, user=None):
    """After an edit, post the change in amount and keep the old values in the audit log."""
    difference = money(record.net_amount - Decimal(old_values.get("net_amount", 0)))
    if difference:
        VendorLedgerEntry.objects.create(
            dairy=record.dairy, vendor=record.vendor, date=date.today(),
            entry_type=VendorLedgerEntry.EntryType.CORRECTION,
            payable=difference if difference > 0 else ZERO,
            paid=-difference if difference < 0 else ZERO,
            collection=record, note=f"Correction of {record.date} intake: {reason}",
        )
    audit(user, "collection.correct", record, reason=reason, **{f"old_{k}": v for k, v in old_values.items()})


@transaction.atomic
def remove_collection(record, reason, user=None):
    if record.net_amount:
        VendorLedgerEntry.objects.create(
            dairy=record.dairy, vendor=record.vendor, date=date.today(),
            entry_type=VendorLedgerEntry.EntryType.CORRECTION, paid=record.net_amount,
            note=f"Deleted {record.date} {record.shift} intake: {reason}",
        )
    audit(user, "collection.delete", record, reason=reason, quantity=record.quantity, net=record.net_amount)
    record.delete()


def vendor_balance(vendor, before=None):
    """Amount the dairy still owes the vendor (negative = vendor has an advance)."""
    entries = VendorLedgerEntry.objects.filter(vendor=vendor)
    if before:
        entries = entries.filter(date__lt=before)
    t = entries.aggregate(p=Sum("payable"), d=Sum("paid"))
    return money(vendor.opening_balance + (t["p"] or ZERO) - (t["d"] or ZERO))


@transaction.atomic
def record_vendor_payment(vendor, amount, method, user=None, *, kind="payment", payment_date=None,
                          reference="", note="", period_start=None, period_end=None):
    amount = money(amount)
    if amount <= ZERO:
        raise BillingError("Payment amount must be more than zero.")
    reference = (reference or "").strip()
    if reference and VendorPayment.objects.filter(
            dairy=vendor.dairy, reference=reference, status=VendorPayment.Status.POSTED).exists():
        raise BillingError("A vendor payment with this reference is already recorded.")
    payment = VendorPayment.objects.create(
        dairy=vendor.dairy, vendor=vendor, date=payment_date or date.today(), amount=amount,
        kind=kind, method=method, reference=reference, note=note,
        period_start=period_start, period_end=period_end,
        created_by=user if getattr(user, "pk", None) else None,
    )
    VendorLedgerEntry.objects.create(
        dairy=vendor.dairy, vendor=vendor, date=payment.date,
        entry_type=VendorLedgerEntry.EntryType.ADVANCE if kind == "advance" else VendorLedgerEntry.EntryType.PAYMENT,
        paid=amount, payment=payment,
        note=f"{'Advance' if kind == 'advance' else 'Payment'} ({method}){' ' + reference if reference else ''}",
    )
    audit(user, "vendor_payment.create", payment, amount=amount, method=method, kind=kind)
    return payment


@transaction.atomic
def reverse_vendor_payment(payment, reason, user=None):
    if not reason:
        raise BillingError("A reason is required to reverse a payment.")
    payment = VendorPayment.objects.select_for_update().get(pk=payment.pk)
    if payment.status == VendorPayment.Status.REVERSED:
        raise BillingError("This payment is already reversed.")
    payment.status = VendorPayment.Status.REVERSED
    payment.reverse_reason = reason
    payment.save(update_fields=["status", "reverse_reason"])
    VendorLedgerEntry.objects.create(
        dairy=payment.dairy, vendor=payment.vendor, date=date.today(),
        entry_type=VendorLedgerEntry.EntryType.PAYMENT_REVERSAL, payable=payment.amount,
        payment=payment, note=f"Payment reversed: {reason}",
    )
    audit(user, "vendor_payment.reverse", payment, reason=reason)
    return payment


def statement(vendor, start, end):
    """Date-range statement: opening, rows with running balance, closing and quality summary."""
    opening = vendor_balance(vendor, before=start)
    balance = opening
    rows = []
    for e in VendorLedgerEntry.objects.filter(vendor=vendor, date__range=(start, end)):
        balance = money(balance + e.payable - e.paid)
        rows.append({
            "id": e.id, "date": e.date, "entry_type": e.entry_type, "description": e.note,
            "payable": str(e.payable), "paid": str(e.paid), "balance": str(balance),
        })
    collections = CollectionRecord.objects.filter(vendor=vendor, date__range=(start, end)).exclude(
        result=CollectionRecord.QualityResult.REJECTED)
    agg = collections.aggregate(qty=Sum("quantity"), fat=Avg("fat"), snf=Avg("snf"),
                                net=Sum("net_amount"), ded=Sum("deduction"), bonus=Sum("bonus"))
    by_type = {}
    for c in collections:
        by_type[c.milk_type] = by_type.get(c.milk_type, ZERO) + c.quantity
    return {
        "vendor": vendor.name, "start": start, "end": end,
        "opening": str(opening), "closing": str(balance), "rows": rows,
        "summary": {
            "quantity": str(money(agg["qty"] or ZERO)),
            "avg_fat": str(round(agg["fat"] or 0, 2)), "avg_snf": str(round(agg["snf"] or 0, 2)),
            "purchase_value": str(money(agg["net"] or ZERO)), "deductions": str(money(agg["ded"] or ZERO)),
            "bonus": str(money(agg["bonus"] or ZERO)),
            "by_milk_type": {k: str(v) for k, v in by_type.items()},
        },
    }


def payables(dairy):
    rows = []
    for vendor in Vendor.objects.filter(dairy=dairy).order_by("name"):
        balance = vendor_balance(vendor)
        last = CollectionRecord.objects.filter(vendor=vendor).order_by("-date").values_list("date", flat=True).first()
        rows.append({"vendor_id": vendor.id, "vendor": vendor.name, "phone": vendor.phone,
                     "payment_cycle": vendor.get_payment_cycle_display(), "upi_id": vendor.upi_id,
                     "balance": str(balance), "last_supply": last})
    return rows
