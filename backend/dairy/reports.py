"""Reports. Each returns the same shape so one screen can search, sort, page and export any of them:
{"columns": [{"key", "label", "type"}], "rows": [...], "totals": {...}}
All figures come from posted records.
"""
from collections import defaultdict
from decimal import Decimal

from .billing import invoice_paid, money
from .finance import sale_value
from .models import (
    CollectionRecord, Customer, Delivery, Expense, Invoice, Payment, ProductionBatch,
)

ZERO = Decimal("0")


def _report(columns, rows):
    cols = [{"key": k, "label": label, "type": kind} for k, label, kind in columns]
    totals = {}
    for key, _, kind in columns:
        if kind in ("money", "qty", "count"):
            totals[key] = str(money(sum((Decimal(r[key]) for r in rows), ZERO)))
    clean = [{k: (str(v) if isinstance(v, Decimal) else v) for k, v in r.items()} for r in rows]
    return {"columns": cols, "rows": clean, "totals": totals}


def _group(items, key, **sums):
    """Group items by key(item) and add up each named value function."""
    groups = defaultdict(lambda: {name: ZERO for name in sums})
    for item in items:
        bucket = groups[key(item)]
        for name, value in sums.items():
            bucket[name] += Decimal(value(item))
    return groups


def _deliveries(dairy, start, end):
    return list(Delivery.objects.filter(dairy=dairy, date__range=(start, end))
                .select_related("customer", "product", "delivered_by"))


def _billable(dairy, start, end):
    return [d for d in _deliveries(dairy, start, end) if d.status in Delivery.BILLABLE]


def _collections(dairy, start, end):
    return list(CollectionRecord.objects.filter(dairy=dairy, date__range=(start, end)).select_related("vendor"))


def _accepted(rows):
    return [c for c in rows if c.result != CollectionRecord.QualityResult.REJECTED]


def vendor_summary(dairy, start, end):
    groups = _group(
        _accepted(_collections(dairy, start, end)), lambda c: c.vendor.name,
        quantity=lambda c: c.quantity, fat=lambda c: c.fat * c.quantity, snf=lambda c: c.snf * c.quantity,
        value=lambda c: c.net_amount, entries=lambda c: 1)
    rows = [{
        "vendor": name, "entries": g["entries"], "quantity": money(g["quantity"]),
        "fat": money(g["fat"] / g["quantity"]) if g["quantity"] else ZERO,
        "snf": money(g["snf"] / g["quantity"]) if g["quantity"] else ZERO,
        "rate": money(g["value"] / g["quantity"]) if g["quantity"] else ZERO,
        "value": money(g["value"]),
    } for name, g in sorted(groups.items())]
    return _report([("vendor", "Vendor", "text"), ("entries", "Entries", "count"), ("quantity", "Quantity", "qty"),
                    ("fat", "Avg fat", "number"), ("snf", "Avg SNF", "number"), ("rate", "Avg rate", "number"),
                    ("value", "Value ₹", "money")], rows)


def collection_register(dairy, start, end):
    rows = [{
        "date": c.date.isoformat(), "shift": c.shift, "vendor": c.vendor.name, "milk": c.milk_type,
        "quantity": c.quantity, "fat": c.fat, "snf": c.snf, "rate": c.rate_per_litre or ZERO,
        "value": c.net_amount, "result": c.result,
    } for c in _collections(dairy, start, end)]
    return _report([("date", "Date", "text"), ("shift", "Session", "text"), ("vendor", "Vendor", "text"),
                    ("milk", "Milk", "text"), ("quantity", "Quantity", "qty"), ("fat", "Fat", "number"),
                    ("snf", "SNF", "number"), ("rate", "Rate", "number"), ("value", "Value ₹", "money"),
                    ("result", "Quality", "text")], rows)


def session_summary(dairy, start, end):
    groups = _group(_accepted(_collections(dairy, start, end)), lambda c: (c.date.isoformat(), c.shift, c.milk_type),
                    quantity=lambda c: c.quantity, value=lambda c: c.net_amount)
    rows = [{"date": d, "shift": s, "milk": m, "quantity": money(g["quantity"]), "value": money(g["value"])}
            for (d, s, m), g in sorted(groups.items())]
    return _report([("date", "Date", "text"), ("shift", "Session", "text"), ("milk", "Milk", "text"),
                    ("quantity", "Quantity", "qty"), ("value", "Value ₹", "money")], rows)


def _sales_by(label, key):
    def build(dairy, start, end):
        groups = _group(_billable(dairy, start, end), key, quantity=lambda d: d.quantity, value=sale_value)
        rows = [{"name": name, "quantity": money(g["quantity"]), "value": money(g["value"])}
                for name, g in sorted(groups.items())]
        return _report([("name", label, "text"), ("quantity", "Quantity", "qty"), ("value", "Sales ₹", "money")], rows)
    return build


def daily_delivery(dairy, start, end):
    rows = [{
        "date": d.date.isoformat(), "customer": d.customer.name, "route": d.route, "product": d.product.name,
        "planned": d.planned_quantity, "quantity": d.quantity, "status": d.status,
        "value": money(sale_value(d)) if d.status in Delivery.BILLABLE else ZERO,
    } for d in _deliveries(dairy, start, end)]
    return _report([("date", "Date", "text"), ("customer", "Customer", "text"), ("route", "Route", "text"),
                    ("product", "Product", "text"), ("planned", "Planned", "qty"), ("quantity", "Actual", "qty"),
                    ("status", "Status", "text"), ("value", "Value ₹", "money")], rows)


def delivery_exceptions(dairy, start, end):
    wanted = {"Extra", "Skipped", "Not delivered", "Customer absent", "Returned", "Cancelled"}
    report = daily_delivery(dairy, start, end)
    rows = [{**r, **{k: Decimal(r[k]) for k in ("planned", "quantity", "value")}}
            for r in report["rows"] if r["status"] in wanted]
    return _report([(c["key"], c["label"], c["type"]) for c in report["columns"]], rows)


def _completion_by(label, key):
    def build(dairy, start, end):
        groups = _group(_deliveries(dairy, start, end), key,
                        stops=lambda d: 1, done=lambda d: int(d.status in Delivery.BILLABLE),
                        pending=lambda d: int(d.status == "Pending"))
        rows = [{
            "name": name, "stops": g["stops"], "done": g["done"], "pending": g["pending"],
            "missed": g["stops"] - g["done"] - g["pending"],
            "percent": money(g["done"] * 100 / g["stops"]) if g["stops"] else ZERO,
        } for name, g in sorted(groups.items())]
        return _report([("name", label, "text"), ("stops", "Stops", "count"), ("done", "Delivered", "count"),
                        ("pending", "Pending", "count"), ("missed", "Missed", "count"),
                        ("percent", "Done %", "number")], rows)
    return build


def unpaid_bills(dairy, start, end):
    rows = []
    for inv in Invoice.objects.filter(dairy=dairy, status="posted", invoice_date__range=(start, end)) \
            .select_related("customer"):
        due = money(inv.subtotal - invoice_paid(inv))
        if due > 0:
            rows.append({"number": inv.number, "customer": inv.customer.name, "phone": inv.customer.phone,
                         "due_date": inv.due_date.isoformat(), "amount": inv.subtotal, "due": due})
    return _report([("number", "Bill", "text"), ("customer", "Customer", "text"), ("phone", "Phone", "text"),
                    ("due_date", "Pay by", "text"), ("amount", "Bill ₹", "money"), ("due", "Unpaid ₹", "money")], rows)


def payment_history(dairy, start, end):
    rows = [{"date": p.date.isoformat(), "customer": p.customer.name, "method": p.get_method_display(),
             "reference": p.reference or "", "status": p.status,
             "amount": p.amount if p.status == "posted" else ZERO}
            for p in Payment.objects.filter(dairy=dairy, date__range=(start, end)).select_related("customer")]
    return _report([("date", "Date", "text"), ("customer", "Customer", "text"), ("method", "Method", "text"),
                    ("reference", "Reference", "text"), ("status", "Status", "text"),
                    ("amount", "Received ₹", "money")], rows)


def payment_methods(dairy, start, end):
    payments = Payment.objects.filter(dairy=dairy, status="posted", date__range=(start, end))
    groups = _group(payments, lambda p: p.get_method_display(), count=lambda p: 1, amount=lambda p: p.amount)
    rows = [{"method": m, "count": g["count"], "amount": money(g["amount"])} for m, g in sorted(groups.items())]
    return _report([("method", "Method", "text"), ("count", "Payments", "count"), ("amount", "Amount ₹", "money")], rows)


def expense_register(dairy, start, end):
    rows = [{"date": e.date.isoformat(), "category": e.category.name, "payee": e.payee, "method": e.method,
             "amount": e.amount}
            for e in Expense.objects.filter(dairy=dairy, status="posted", date__range=(start, end))
            .select_related("category")]
    return _report([("date", "Date", "text"), ("category", "Category", "text"), ("payee", "Paid to", "text"),
                    ("method", "Method", "text"), ("amount", "Amount ₹", "money")], rows)


def inactive_customers(dairy, start, end):
    """Customers with nothing delivered in the period."""
    served = {d.customer_id for d in _billable(dairy, start, end)}
    rows = []
    for c in Customer.objects.filter(dairy=dairy).order_by("name"):
        if c.id in served:
            continue
        last = Delivery.objects.filter(customer=c, status__in=Delivery.BILLABLE).order_by("-date") \
            .values_list("date", flat=True).first()
        rows.append({"customer": c.name, "phone": c.phone, "route": c.route,
                     "last": last.isoformat() if last else "Never", "active": "Yes" if c.is_active else "No"})
    return _report([("customer", "Customer", "text"), ("phone", "Phone", "text"), ("route", "Route", "text"),
                    ("last", "Last delivery", "text"), ("active", "Marked active", "text")], rows)


def production_register(dairy, start, end):
    rows = [{"date": b.date.isoformat(), "batch": b.batch_no, "input": b.input_product.name,
             "used": b.input_quantity, "output": b.output_product.name, "made": b.output_quantity,
             "wastage": b.wastage_quantity}
            for b in ProductionBatch.objects.filter(dairy=dairy, date__range=(start, end))
            .select_related("input_product", "output_product")]
    return _report([("date", "Date", "text"), ("batch", "Batch", "text"), ("input", "Input", "text"),
                    ("used", "Used", "qty"), ("output", "Product", "text"), ("made", "Made", "qty"),
                    ("wastage", "Wastage", "qty")], rows)


REPORTS = {
    "vendor-summary": ("Vendor", "Vendor comparison (fat, SNF, value)", vendor_summary),
    "collection-register": ("Vendor", "Collection register and rate history", collection_register),
    "session-summary": ("Vendor", "Collection by session", session_summary),
    "daily-delivery": ("Customer", "Daily delivery", daily_delivery),
    "consumption": ("Customer", "Consumption by customer",
                    _sales_by("Customer", lambda d: d.customer.name)),
    "unpaid-bills": ("Customer", "Unpaid bills", unpaid_bills),
    "payment-history": ("Customer", "Payment history", payment_history),
    "inactive-customers": ("Customer", "Inactive customers", inactive_customers),
    "product-sales": ("Sales", "Sales by product", _sales_by("Product", lambda d: d.product.name)),
    "area-sales": ("Sales", "Sales by area", _sales_by("Area", lambda d: d.area or "—")),
    "route-sales": ("Sales", "Sales by route", _sales_by("Route", lambda d: d.route or "—")),
    "daily-sales": ("Sales", "Sales by day", _sales_by("Date", lambda d: d.date.isoformat())),
    "delivery-exceptions": ("Sales", "Extra, skipped and cancelled deliveries", delivery_exceptions),
    "route-completion": ("Operations", "Route summary and completion",
                         _completion_by("Route", lambda d: d.route or "—")),
    "staff-performance": ("Operations", "Delivery staff performance",
                          _completion_by("Staff", lambda d: d.delivered_by.get_full_name() or d.delivered_by.username
                                         if d.delivered_by else "Not recorded")),
    "payment-methods": ("Finance", "Collection by payment method", payment_methods),
    "expenses": ("Finance", "Expenses", expense_register),
    "production": ("Inventory", "Production and wastage", production_register),
}
