"""Fill amounts for collections recorded before rate rules existed and post them to the vendor ledger."""
from decimal import ROUND_HALF_UP, Decimal

from django.db import migrations


def backfill(apps, schema_editor):
    CollectionRecord = apps.get_model("dairy", "CollectionRecord")
    VendorLedgerEntry = apps.get_model("dairy", "VendorLedgerEntry")
    for record in CollectionRecord.objects.all():
        amount = (record.quantity * record.rate_per_litre).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if record.result == "Rejected":
            amount = Decimal("0")
        record.gross_amount = amount
        record.net_amount = amount
        record.rate_source = "manual" if record.rate_per_litre else "none"
        record.save(update_fields=["gross_amount", "net_amount", "rate_source"])
        if amount:
            VendorLedgerEntry.objects.create(
                dairy_id=record.dairy_id, vendor_id=record.vendor_id, date=record.date,
                entry_type="collection", payable=amount, collection=record,
                note=f"{record.shift} {record.milk_type} {record.quantity} L",
            )


class Migration(migrations.Migration):
    dependencies = [("dairy", "0008_vendor_rates_settlement")]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
