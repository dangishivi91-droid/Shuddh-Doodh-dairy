"""Who hears about what. Built from audit events so every posted action can notify.

Only in-app notifications are stored here. An SMS/WhatsApp sender can read the
same rows once a provider is chosen.
"""
from decimal import Decimal

from .models import (
    CollectionRecord, Invoice, Notification, Payment, StockCount, UserProfile, VendorPayment,
)

MANAGERS = ("owner", "manager")


def _users(dairy_id, roles=(), customer_id=None, vendor_id=None):
    profiles = UserProfile.objects.filter(dairy_id=dairy_id, user__is_active=True)
    if customer_id:
        profiles = profiles.filter(customer_id=customer_id)
    elif vendor_id:
        profiles = profiles.filter(vendor_id=vendor_id)
    else:
        profiles = profiles.filter(role__in=roles)
    return [p.user_id for p in profiles]


def send(dairy_id, user_ids, kind, title, body="", link=""):
    Notification.objects.bulk_create([
        Notification(dairy_id=dairy_id, user_id=uid, kind=kind, title=title[:140], body=body[:255], link=link)
        for uid in set(user_ids)
    ])


def rupees(value):
    return f"₹{Decimal(value or 0):,.2f}"


def from_audit(action, obj, details):
    dairy_id = getattr(obj, "dairy_id", None)
    if not dairy_id:
        return
    if action == "invoice.create" and isinstance(obj, Invoice):
        send(dairy_id, _users(dairy_id, customer_id=obj.customer_id), "bill",
             f"New bill {obj.number}: {rupees(obj.subtotal)}",
             f"{obj.period_start} to {obj.period_end}. Total due {rupees(obj.net_payable)} by {obj.due_date}.", "/my")
    elif action == "invoice.void" and isinstance(obj, Invoice):
        send(dairy_id, _users(dairy_id, customer_id=obj.customer_id), "bill",
             f"Bill {obj.number} cancelled", details.get("reason", ""), "/my")
    elif action == "payment.create" and isinstance(obj, Payment):
        send(dairy_id, _users(dairy_id, customer_id=obj.customer_id), "payment",
             f"Payment received: {rupees(obj.amount)}", f"{obj.get_method_display()} on {obj.date}. Thank you.", "/my")
    elif action == "collection.create" and isinstance(obj, CollectionRecord):
        rejected = obj.result == CollectionRecord.QualityResult.REJECTED
        send(dairy_id, _users(dairy_id, vendor_id=obj.vendor_id), "collection",
             f"Milk {'rejected' if rejected else 'received'}: {obj.quantity} {obj.unit}",
             f"{obj.date} {obj.shift}, fat {obj.fat}, SNF {obj.snf}, amount {rupees(obj.net_amount)}", "/my")
    elif action == "vendor_payment.create" and isinstance(obj, VendorPayment):
        send(dairy_id, _users(dairy_id, vendor_id=obj.vendor_id), "payment",
             f"Payment sent: {rupees(obj.amount)}", f"{obj.method.upper()} on {obj.date}", "/my")
    elif action == "stock_count.create" and isinstance(obj, StockCount) and obj.variance:
        send(dairy_id, _users(dairy_id, MANAGERS), "stock",
             f"Stock count needs approval: {obj.product.name}",
             f"System {obj.system_quantity}, counted {obj.counted_quantity}. {obj.reason}", "/stock")


def low_stock(product, before, after):
    """Tell owner/manager once, when stock first drops to the reorder level."""
    if product.reorder_at and before > product.reorder_at >= after:
        send(product.dairy_id, _users(product.dairy_id, MANAGERS), "stock",
             f"Low stock: {product.name}", f"Only {after} {product.unit} left (reorder at {product.reorder_at}).",
             "/stock")
