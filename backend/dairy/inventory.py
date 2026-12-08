"""Stock: auto-posting from collections and deliveries, production batches, stock counts.

Stock is never stored as a number that can drift; it is always opening stock
plus the signed sum of StockMovement rows. Every automatic movement links to
the collection, delivery, batch or count that caused it.
"""
from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum

from . import notifications
from .billing import BillingError, audit, money
from .models import (
    CollectionRecord, Delivery, Product, ProductionBatch, StockCount, StockMovement,
)

ZERO = Decimal("0")
IN_TYPES = ["Purchase", "Production", "Return"]
OUT_TYPES = ["Sale", "Wastage", "Consumption"]


def _sum(qs):
    return qs.aggregate(s=Sum("quantity"))["s"] or ZERO


def stock_on_hand(product, upto=None, before=None):
    moves = StockMovement.objects.filter(product=product)
    if upto:
        moves = moves.filter(date__lte=upto)
    if before:
        moves = moves.filter(date__lt=before)
    plus = _sum(moves.filter(movement_type__in=IN_TYPES)) + _sum(moves.filter(movement_type="Adjustment"))
    minus = _sum(moves.filter(movement_type__in=OUT_TYPES))
    return product.opening_stock + plus - minus


def check_stock(product, quantity_out, day=None):
    """Raise if taking quantity_out would push stock below zero (unless the dairy allows it)."""
    if product.dairy.allow_negative_stock or not product.track_inventory:
        return
    available = stock_on_hand(product)
    if quantity_out > available:
        raise BillingError(
            f"Only {available} {product.unit} of {product.name} in stock; cannot take out {quantity_out}."
        )


def move(product, movement_type, quantity, day, user=None, **links):
    if not quantity:
        return None
    before = stock_on_hand(product) if product.track_inventory else None
    movement = StockMovement.objects.create(
        dairy=product.dairy, product=product, movement_type=movement_type, quantity=quantity,
        date=day, created_by=user if getattr(user, "pk", None) else None, **links,
    )
    if before is not None and movement.signed_quantity < 0:
        notifications.low_stock(product, before, before + movement.signed_quantity)
    return movement


# ------------------------------------------------------------- raw milk in

def raw_milk_product(dairy, milk_type):
    product = Product.objects.filter(dairy=dairy, raw_milk_type__iexact=milk_type).first()
    if product is None:
        product = Product.objects.create(
            dairy=dairy, name=f"Raw {milk_type}", category="Raw milk", unit="L",
            raw_milk_type=milk_type, track_inventory=True,
        )
    return product


def _accepted_quantity(record):
    if record is None or record.result == CollectionRecord.QualityResult.REJECTED:
        return ZERO
    return record.quantity


@transaction.atomic
def sync_collection_stock(record, user=None, deleted=False):
    """Make raw-milk stock for this collection equal its accepted quantity."""
    existing = list(StockMovement.objects.filter(collection=record).select_related("product")) if record.pk else []
    posted = sum((m.signed_quantity for m in existing), ZERO)
    old_product = existing[0].product if existing else None
    wanted = ZERO if deleted else _accepted_quantity(record)
    product = raw_milk_product(record.dairy, record.milk_type) if wanted else old_product
    if product is None:
        return
    if old_product and old_product != product and posted:
        # Milk type was corrected: take it out of the old raw-milk stock first.
        move(old_product, "Adjustment", -posted, date.today(), user, source="collection", collection=record,
             note=f"Collection {record.date} moved to {product.name}")
        posted = ZERO
    difference = wanted - posted
    if not difference:
        return
    if not existing and difference > 0:
        move(product, "Purchase", difference, record.date, user, source="collection", collection=record,
             note=f"{record.vendor.name} {record.shift}")
    else:
        move(product, "Adjustment", difference, date.today(), user, source="collection",
             collection=None if deleted else record,
             note=f"Collection {record.date} {record.vendor.name} corrected")


# --------------------------------------------------------------- sales out

def _delivered_quantity(delivery):
    if delivery.status not in Delivery.BILLABLE:
        return ZERO
    return delivery.quantity


@transaction.atomic
def sync_delivery_stock(delivery, user=None):
    """Keep finished-goods stock in line with what was actually delivered."""
    if not delivery.product.track_inventory:
        return
    posted = -sum((m.signed_quantity for m in delivery.stock_movements.all()), ZERO)  # positive = sold
    wanted = _delivered_quantity(delivery)
    difference = wanted - posted
    if difference > 0:
        move(delivery.product, "Sale", difference, delivery.date, user, source="delivery", delivery=delivery,
             note=f"{delivery.customer.name}")
    elif difference < 0:
        move(delivery.product, "Return", -difference, date.today(), user, source="delivery", delivery=delivery,
             note=f"{delivery.customer.name}: {delivery.status}")


# --------------------------------------------------------------- production

def next_batch_no(dairy, day):
    prefix = f"B{day:%Y%m%d}-"
    count = ProductionBatch.objects.filter(dairy=dairy, batch_no__startswith=prefix).count()
    return f"{prefix}{count + 1:02d}"


@transaction.atomic
def create_batch(dairy, user=None, **data):
    input_qty, output_qty = Decimal(data["input_quantity"]), Decimal(data["output_quantity"])
    wastage = Decimal(data.get("wastage_quantity") or 0)
    if input_qty <= 0 or output_qty < 0 or wastage < 0:
        raise BillingError("Input must be more than zero; output and wastage cannot be negative.")
    if data["input_product"].pk == data["output_product"].pk:
        raise BillingError("Input and output products must be different.")
    check_stock(data["input_product"], input_qty)
    day = data.get("date") or date.today()
    batch = ProductionBatch.objects.create(
        dairy=dairy, batch_no=data.get("batch_no") or next_batch_no(dairy, day), date=day,
        input_product=data["input_product"], input_quantity=input_qty,
        output_product=data["output_product"], output_quantity=output_qty, wastage_quantity=wastage,
        operator=user if getattr(user, "pk", None) else None, notes=data.get("notes", ""),
    )
    move(batch.input_product, "Consumption", input_qty, day, user, source="production", batch=batch,
         note=f"Batch {batch.batch_no}")
    move(batch.output_product, "Production", output_qty, day, user, source="production", batch=batch,
         note=f"Batch {batch.batch_no}")
    move(batch.output_product, "Wastage", wastage, day, user, source="production", batch=batch,
         note=f"Batch {batch.batch_no} wastage")
    audit(user, "production.create", batch, input=input_qty, output=output_qty, wastage=wastage)
    return batch


# --------------------------------------------------------------- stock count

@transaction.atomic
def record_count(dairy, product, counted, reason="", user=None, day=None):
    system = stock_on_hand(product)
    counted = Decimal(counted)
    count = StockCount.objects.create(
        dairy=dairy, product=product, date=day or date.today(), system_quantity=system,
        counted_quantity=counted, variance=counted - system, reason=reason,
        counted_by=user if getattr(user, "pk", None) else None,
    )
    audit(user, "stock_count.create", count, system=system, counted=counted)
    return count


@transaction.atomic
def decide_count(count, approve, user=None):
    count = StockCount.objects.select_for_update().get(pk=count.pk)
    if count.status != StockCount.Status.PENDING:
        raise BillingError("This count was already decided.")
    if approve and count.variance and not count.reason:
        raise BillingError("A reason is needed before approving a stock difference.")
    count.status = StockCount.Status.APPROVED if approve else StockCount.Status.REJECTED
    count.approved_by = user if getattr(user, "pk", None) else None
    count.save(update_fields=["status", "approved_by"])
    if approve and count.variance:
        move(count.product, "Adjustment", count.variance, date.today(), user, source="stock_count",
             stock_count=count, note=f"Stock count: {count.reason}")
    audit(user, "stock_count.approve" if approve else "stock_count.reject", count, variance=count.variance)
    return count


# ----------------------------------------------------------------- reports

def summary(dairy, start, end):
    """Opening, in/out by type and closing for every tracked product in the period."""
    rows = []
    for product in Product.objects.filter(dairy=dairy, track_inventory=True).order_by("category", "name"):
        opening = stock_on_hand(product, before=start)
        moves = StockMovement.objects.filter(product=product, date__range=(start, end))
        by_type = {t: _sum(moves.filter(movement_type=t)) for t in StockMovement.SIGN}
        closing = stock_on_hand(product, upto=end)
        rows.append({
            "product_id": product.id, "product": product.name, "category": product.category,
            "unit": product.unit, "opening": str(money(opening)),
            **{t.lower(): str(money(v)) for t, v in by_type.items()},
            "closing": str(money(closing)), "reorder_at": str(money(product.reorder_at)),
            "low": closing <= product.reorder_at,
            "value": str(money(closing * (product.purchase_rate or product.sale_rate))),
        })
    return rows
