"""Money overview and daily closing.

Assumptions (documented in the README):
- one money account per kind: cash, UPI/online, bank/cheque;
- accrual sales = delivered quantity x the rate kept on the delivery;
- procurement cost = net payable of milk collected in the period;
- stock valuation and production cost allocation are not part of the margin.
"""
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Sum

from . import inventory, procurement
from .billing import BillingError, audit, customer_balance, money
from .models import (
    Account, Adjustment, CollectionRecord, Customer, DailyClosing, Delivery, Expense, Payment, StockCount,
    VendorPayment,
)

ZERO = Decimal("0")
KINDS = ["cash", "upi", "bank"]
KIND_OF = {"cash": "cash", "upi": "upi", "online": "upi", "bank": "bank", "cheque": "bank"}


def _by_kind(queryset):
    totals = {k: ZERO for k in KINDS}
    for row in queryset.values("method").annotate(total=Sum("amount")):
        totals[KIND_OF.get(row["method"], "bank")] += row["total"] or ZERO
    return totals


def money_flows(dairy, **date_filter):
    """Posted receipts, vendor payments and expenses, split by account kind."""
    return {
        "received": _by_kind(Payment.objects.filter(dairy=dairy, status="posted", **date_filter)),
        "paid_vendors": _by_kind(VendorPayment.objects.filter(dairy=dairy, status="posted", **date_filter)),
        "expenses": _by_kind(Expense.objects.filter(dairy=dairy, status="posted", **date_filter)),
        "refunds": _by_kind(Adjustment.objects.filter(
            dairy=dairy, kind="refund", status="posted", **date_filter)),
    }


def account_balances(dairy, upto):
    opening = dict(Account.objects.filter(dairy=dairy).values_list("kind", "opening_balance"))
    flows = money_flows(dairy, date__lte=upto)
    return {
        k: money(opening.get(k, ZERO) + flows["received"][k] - flows["paid_vendors"][k] - flows["expenses"][k]
                 - flows["refunds"][k])
        for k in KINDS
    }


def _sales(dairy, start, end):
    rows = Delivery.objects.filter(dairy=dairy, date__range=(start, end), status__in=Delivery.BILLABLE)
    return rows.select_related("product", "customer")


def sale_value(delivery):
    rate = delivery.rate if delivery.rate is not None else delivery.product.sale_rate
    return delivery.quantity * rate


def overview(dairy, start, end):
    """Accrual margin and cash flow for the period, kept apart on purpose."""
    sales = sum((sale_value(d) for d in _sales(dairy, start, end)), ZERO)
    purchases = CollectionRecord.objects.filter(dairy=dairy, date__range=(start, end))
    procurement_cost = purchases.aggregate(s=Sum("net_amount"))["s"] or ZERO
    expenses = Expense.objects.filter(dairy=dairy, status="posted", date__range=(start, end))
    by_category = [
        {"category": r["category__name"], "amount": str(money(r["total"]))}
        for r in expenses.values("category__name").annotate(total=Sum("amount")).order_by("-total")
    ]
    expense_total = expenses.aggregate(s=Sum("amount"))["s"] or ZERO
    flows = money_flows(dairy, date__range=(start, end))
    cash_in = sum(flows["received"].values())
    cash_out = sum(sum(flows[name].values()) for name in ("paid_vendors", "expenses", "refunds"))
    notes = Adjustment.objects.filter(dairy=dairy, status="posted", date__range=(start, end))
    credits = notes.filter(kind="credit").aggregate(s=Sum("amount"))["s"] or ZERO
    charges = notes.filter(kind__in=["debit", "late_fee"]).aggregate(s=Sum("amount"))["s"] or ZERO
    receivables = sum((max(customer_balance(c), ZERO) for c in Customer.objects.filter(dairy=dairy)), ZERO)
    payables = sum((max(Decimal(r["balance"]), ZERO) for r in procurement.payables(dairy)), ZERO)
    return {
        "from": start, "to": end,
        "sales": str(money(sales)), "procurement": str(money(procurement_cost)),
        "expenses": str(money(expense_total)),
        "credit_notes": str(money(credits)), "other_charges": str(money(charges)),
        "operating_margin": str(money(sales - credits + charges - procurement_cost - expense_total)),
        "margin_note": "Estimate: stock on hand and production cost are not valued.",
        "expense_by_category": by_category,
        "cash_in": str(money(cash_in)), "cash_out": str(money(cash_out)),
        "net_cash_flow": str(money(cash_in - cash_out)),
        "flows": {name: {k: str(money(v)) for k, v in kinds.items()} for name, kinds in flows.items()},
        "balances": {k: str(v) for k, v in account_balances(dairy, end).items()},
        "receivables": str(money(receivables)), "payables": str(money(payables)),
    }


def closing_summary(dairy, day):
    flows = money_flows(dairy, date=day)
    duplicates = (
        Payment.objects.filter(dairy=dairy, status="posted", date=day)
        .values("customer__name", "amount", "method").annotate(n=Count("id")).filter(n__gt=1)
    )
    exceptions = {
        "pending_deliveries": Delivery.objects.filter(
            dairy=dairy, date=day, status=Delivery.Status.PENDING).count(),
        "pending_stock_counts": StockCount.objects.filter(dairy=dairy, date=day, status="pending").count(),
        "collections_needing_review": CollectionRecord.objects.filter(
            dairy=dairy, date=day, result=CollectionRecord.QualityResult.REVIEW).count(),
        "reversed_customer_payments": Payment.objects.filter(dairy=dairy, date=day, status="reversed").count(),
        "reversed_vendor_payments": VendorPayment.objects.filter(dairy=dairy, date=day, status="reversed").count(),
        "void_expenses": Expense.objects.filter(dairy=dairy, date=day, status="void").count(),
        "possible_duplicate_payments": [
            f"{d['customer__name']}: {d['n']} x {money(d['amount'])} ({d['method']})" for d in duplicates
        ],
    }
    counts = [
        {"product": c.product.name, "system": str(c.system_quantity), "counted": str(c.counted_quantity),
         "variance": str(c.variance), "reason": c.reason, "status": c.status,
         "approved_by": c.approved_by.username if c.approved_by else None}
        for c in StockCount.objects.filter(dairy=dairy, date=day).select_related("product", "approved_by")
    ]
    return {
        "date": day.isoformat(),
        "stock": inventory.summary(dairy, day, day),
        "stock_counts": counts,
        "money": {name: {k: str(money(v)) for k, v in kinds.items()} for name, kinds in flows.items()},
        "balances": {k: str(v) for k, v in account_balances(dairy, day).items()},
        "exceptions": exceptions,
    }


@transaction.atomic
def close_day(dairy, day, counted, notes="", user=None):
    if day > date.today():
        raise BillingError("A future day cannot be closed.")
    snapshot = closing_summary(dairy, day)
    clean, variance = {}, {}
    for kind, value in (counted or {}).items():
        if kind not in KINDS or value in ("", None):
            continue
        try:
            amount = money(str(value))
        except ArithmeticError:
            raise BillingError(f"Counted {kind} amount is not a number.")
        clean[kind] = str(amount)
        difference = amount - Decimal(snapshot["balances"][kind])
        if difference:
            variance[kind] = str(difference)
    if variance and not notes.strip():
        raise BillingError("Counted money differs from the books. Write the reason in notes.")
    snapshot["money_variance"] = variance
    last = DailyClosing.objects.filter(dairy=dairy, date=day).order_by("-revision").first()
    closing = DailyClosing.objects.create(
        dairy=dairy, date=day, revision=(last.revision + 1) if last else 1, snapshot=snapshot,
        counted=clean, notes=notes.strip(), closed_by=user if getattr(user, "pk", None) else None,
    )
    audit(user, "day.close", closing, date=day, revision=closing.revision, variance=variance)
    return closing


def changes_since(closing):
    """What moved on a closed day after it was closed (every change keeps its own audit row)."""
    now = closing_summary(closing.dairy, closing.date)
    changes = []
    for name, kinds in now["money"].items():
        for kind, value in kinds.items():
            before = closing.snapshot["money"].get(name, {}).get(kind, "0.00")
            if Decimal(before) != Decimal(value):
                changes.append(f"{name.replace('_', ' ')} ({kind}): {before} → {value}")
    stock_before = {r["product_id"]: r["closing"] for r in closing.snapshot["stock"]}
    for row in now["stock"]:
        before = stock_before.get(row["product_id"], "0.00")
        if Decimal(before) != Decimal(row["closing"]):
            changes.append(f"{row['product']} closing stock: {before} → {row['closing']}")
    return changes


def daily_series(dairy, start, end):
    """Per-day numbers for dashboard charts."""
    days = defaultdict(lambda: defaultdict(lambda: ZERO))
    for r in CollectionRecord.objects.filter(dairy=dairy, date__range=(start, end)):
        days[r.date]["milk"] += r.quantity
        days[r.date]["procurement"] += r.net_amount
    for d in _sales(dairy, start, end):
        days[d.date]["sales"] += sale_value(d)
    for p in Payment.objects.filter(dairy=dairy, status="posted", date__range=(start, end)):
        days[p.date]["received"] += p.amount
    for e in Expense.objects.filter(dairy=dairy, status="posted", date__range=(start, end)):
        days[e.date]["expenses"] += e.amount
    out, day = [], start
    while day <= end:
        row = days.get(day, {})
        out.append({"date": day.isoformat(), **{
            key: str(money(row.get(key, ZERO))) for key in ("milk", "procurement", "sales", "received", "expenses")
        }})
        day += timedelta(days=1)
    return out
