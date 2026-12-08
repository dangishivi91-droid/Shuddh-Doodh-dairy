from django.db import migrations


def backfill(apps, schema_editor):
    Delivery = apps.get_model("dairy", "Delivery")
    for delivery in Delivery.objects.filter(rate__isnull=True).select_related("product"):
        delivery.rate = delivery.product.sale_rate
        delivery.planned_quantity = delivery.quantity
        delivery.save(update_fields=["rate", "planned_quantity"])


class Migration(migrations.Migration):
    dependencies = [("dairy", "0003_subscriptions_billing_ledger")]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
