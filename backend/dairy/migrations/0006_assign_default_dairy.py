"""Put every existing record into one default dairy so nothing is lost."""
from django.db import migrations

TENANT_MODELS = [
    "Customer", "Vendor", "CollectionRecord", "Product", "Delivery", "StockMovement",
    "FinanceTransaction", "TeamMember", "Task", "Subscription", "Invoice", "Payment",
    "LedgerEntry", "AuditLog",
]


def assign(apps, schema_editor):
    Dairy = apps.get_model("dairy", "Dairy")
    UserProfile = apps.get_model("dairy", "UserProfile")
    has_data = any(apps.get_model("dairy", m).objects.exists() for m in TENANT_MODELS) \
        or UserProfile.objects.exists()
    if not has_data:
        return
    dairy, _ = Dairy.objects.get_or_create(
        slug="shuddh-doodh", defaults={"name": "Shuddh Doodh Dairy", "plan": "pro"}
    )
    for name in TENANT_MODELS:
        apps.get_model("dairy", name).objects.filter(dairy__isnull=True).update(dairy=dairy)
    UserProfile.objects.filter(dairy__isnull=True).exclude(role="superadmin").update(dairy=dairy)


class Migration(migrations.Migration):
    dependencies = [("dairy", "0005_add_dairy_tenant")]
    operations = [migrations.RunPython(assign, migrations.RunPython.noop)]
