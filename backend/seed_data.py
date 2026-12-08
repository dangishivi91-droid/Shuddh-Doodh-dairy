"""Seed initial dairy data for local development."""
import os
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
os.environ.setdefault('DJANGO_SECRET_KEY', 'dev-secret-key-for-seeding-only')
os.environ.setdefault('DJANGO_DEBUG', 'true')

django.setup()

from dairy.models import (
    Customer, Vendor, CollectionRecord, Product,
    Delivery, StockMovement, FinanceTransaction,
    TeamMember, Task,
)

from datetime import date, timedelta

from dairy.models import Dairy

# Everything below belongs to one demo dairy (tenant).
dairy, _ = Dairy.objects.get_or_create(
    slug="shuddh-doodh", defaults={"name": "Shuddh Doodh Dairy", "plan": "pro"}
)

print("Seeding Shuddh Doodh Dairy data...")

customers = [
    {"name": "Ramesh Patel", "phone": "9876543210", "address": "North Street, Village A", "joined_on": date(2024, 1, 15)},
    {"name": "Sita Devi", "phone": "9876543211", "address": "East Road, Village B", "joined_on": date(2024, 2, 10)},
    {"name": "Mohan Kumar", "phone": "9876543212", "address": "West Lane, Village C", "joined_on": date(2024, 3, 5)},
    {"name": "Lakshmi Bai", "phone": "9876543213", "address": "South Colony, Village D", "joined_on": date(2024, 3, 20)},
    {"name": "Arjun Singh", "phone": "9876543214", "address": "Central Market, Village E", "joined_on": date(2024, 4, 1)},
]
for c in customers:
    Customer.objects.get_or_create(dairy=dairy, name=c["name"], defaults=c)
print(f"Customers: {Customer.objects.count()}")

vendors = [
    {"name": "Gopal Dairy Farm", "phone": "9123456780", "village": "Green Valley", "milk_type": "Cow milk", "joined_on": date(2024, 1, 5)},
    {"name": "Hari Milk Supply", "phone": "9123456781", "village": "River Side", "milk_type": "Buffalo milk", "joined_on": date(2024, 1, 12)},
    {"name": "Ravi Fresh Milk", "phone": "9123456782", "village": "Hill Top", "milk_type": "Cow milk", "joined_on": date(2024, 2, 1)},
    {"name": "Suresh Dairy", "phone": "9123456783", "village": "Lake View", "milk_type": "Buffalo milk", "joined_on": date(2024, 2, 15)},
]
for v in vendors:
    Vendor.objects.get_or_create(dairy=dairy, name=v["name"], defaults=v)
print(f"Vendors: {Vendor.objects.count()}")

products = [
    {"name": "Toned Milk", "category": "Milk", "unit": "Litre", "opening_stock": 50, "reorder_at": 10, "purchase_rate": 42, "sale_rate": 55},
    {"name": "Full Cream Milk", "category": "Milk", "unit": "Litre", "opening_stock": 30, "reorder_at": 8, "purchase_rate": 55, "sale_rate": 70},
    {"name": "Curd", "category": "Dairy", "unit": "Kg", "opening_stock": 20, "reorder_at": 5, "purchase_rate": 35, "sale_rate": 48},
    {"name": "Paneer", "category": "Dairy", "unit": "Kg", "opening_stock": 15, "reorder_at": 4, "purchase_rate": 220, "sale_rate": 300},
    {"name": "Butter", "category": "Dairy", "unit": "Kg", "opening_stock": 10, "reorder_at": 3, "purchase_rate": 450, "sale_rate": 550},
    {"name": "Ghee", "category": "Dairy", "unit": "Kg", "opening_stock": 8, "reorder_at": 2, "purchase_rate": 950, "sale_rate": 1100},
]
for p in products:
    Product.objects.get_or_create(dairy=dairy, name=p["name"], defaults=p)
print(f"Products: {Product.objects.count()}")

vendor_qs = list(Vendor.objects.filter(dairy=dairy))
today = date.today()
collections_data = [
    {"vendor": vendor_qs[0], "date": today, "shift": "Morning", "milk_type": "Cow milk", "quantity": 45.5, "fat": 4.2, "snf": 8.5, "temperature": 4.0, "result": "Passed", "rate_per_litre": 42.0},
    {"vendor": vendor_qs[1], "date": today, "shift": "Morning", "milk_type": "Buffalo milk", "quantity": 38.0, "fat": 6.5, "snf": 9.2, "temperature": 4.5, "result": "Passed", "rate_per_litre": 55.0},
    {"vendor": vendor_qs[2], "date": today, "shift": "Evening", "milk_type": "Cow milk", "quantity": 42.0, "fat": 4.0, "snf": 8.3, "temperature": 5.0, "result": "Passed", "rate_per_litre": 42.0},
    {"vendor": vendor_qs[0], "date": today - timedelta(days=1), "shift": "Morning", "milk_type": "Cow milk", "quantity": 48.0, "fat": 4.3, "snf": 8.6, "temperature": 3.8, "result": "Passed", "rate_per_litre": 42.0},
    {"vendor": vendor_qs[3], "date": today - timedelta(days=1), "shift": "Evening", "milk_type": "Buffalo milk", "quantity": 35.5, "fat": 6.8, "snf": 9.0, "temperature": 4.2, "result": "Needs review", "rate_per_litre": 55.0},
]
for c in collections_data:
    CollectionRecord.objects.get_or_create(dairy=dairy, 
        vendor=c["vendor"], date=c["date"], shift=c["shift"],
        defaults={k: v for k, v in c.items() if k not in ("vendor", "date", "shift")}
    )
print(f"Collection records: {CollectionRecord.objects.count()}")

product_qs = list(Product.objects.filter(dairy=dairy))
movements_data = [
    {"product": product_qs[0], "date": today, "movement_type": "Purchase", "quantity": 100, "note": "Morning dairy supply"},
    {"product": product_qs[1], "date": today, "movement_type": "Purchase", "quantity": 60, "note": "Fresh cream stock"},
    {"product": product_qs[0], "date": today, "movement_type": "Sale", "quantity": 25.5, "note": "Customer deliveries"},
    {"product": product_qs[2], "date": today, "movement_type": "Production", "quantity": 15, "note": "Curd from toned milk"},
    {"product": product_qs[3], "date": today - timedelta(days=1), "movement_type": "Sale", "quantity": 8, "note": "Paneer orders"},
]
for m in movements_data:
    StockMovement.objects.get_or_create(dairy=dairy, 
        product=m["product"], date=m["date"], movement_type=m["movement_type"],
        defaults={"quantity": m["quantity"], "note": m["note"]}
    )
print(f"Stock movements: {StockMovement.objects.count()}")

deliveries_data = [
    {"customer": Customer.objects.get(dairy=dairy, name="Ramesh Patel"), "product": product_qs[0], "date": today, "quantity": 2.0, "area": "North", "route": "Route 1", "status": "Delivered"},
    {"customer": Customer.objects.get(dairy=dairy, name="Sita Devi"), "product": product_qs[0], "date": today, "quantity": 1.5, "area": "East", "route": "Route 2", "status": "Delivered"},
    {"customer": Customer.objects.get(dairy=dairy, name="Mohan Kumar"), "product": product_qs[1], "date": today, "quantity": 1.0, "area": "West", "route": "Route 3", "status": "Extra"},
    {"customer": Customer.objects.get(dairy=dairy, name="Lakshmi Bai"), "product": product_qs[2], "date": today - timedelta(days=1), "quantity": 0.5, "area": "South", "route": "Route 4", "status": "Delivered"},
    {"customer": Customer.objects.get(dairy=dairy, name="Arjun Singh"), "product": product_qs[0], "date": today - timedelta(days=1), "quantity": 2.0, "area": "Central", "route": "Route 1", "status": "Skipped"},
]
for d in deliveries_data:
    Delivery.objects.get_or_create(dairy=dairy, 
        customer=d["customer"], product=d["product"], date=d["date"], subscription=None,
        defaults={k: v for k, v in d.items() if k not in ("customer", "product", "date")}
    )
print(f"Deliveries: {Delivery.objects.count()}")

finance_data = [
    {"date": today, "transaction_type": "Sale invoice", "party": "Ramesh Patel", "amount": 140.00, "method": "Cash", "note": "Milk delivery"},
    {"date": today, "transaction_type": "Customer receipt", "party": "Ramesh Patel", "amount": 140.00, "method": "Cash", "note": "Payment received"},
    {"date": today - timedelta(days=1), "transaction_type": "Sale invoice", "party": "Sita Devi", "amount": 105.00, "method": "UPI", "note": "Milk delivery"},
    {"date": today - timedelta(days=1), "transaction_type": "Vendor bill", "party": "Gopal Dairy Farm", "amount": 1911.00, "method": "", "note": "Milk collection"},
    {"date": today - timedelta(days=2), "transaction_type": "Expense", "party": "Electricity bill", "amount": 500.00, "method": "Bank", "note": "Dairy plant electricity"},
]
for f in finance_data:
    FinanceTransaction.objects.get_or_create(dairy=dairy, 
        date=f["date"], transaction_type=f["transaction_type"], party=f["party"], amount=f["amount"],
        defaults={"method": f["method"], "note": f["note"]}
    )
print(f"Finance transactions: {FinanceTransaction.objects.count()}")

team_data = [
    {"name": "Priya Sharma", "role": "Operations lead", "permissions": ["home", "collection", "inventory", "sales"]},
    {"name": "Amit Verma", "role": "Accounts", "permissions": ["home", "finance", "sales"]},
    {"name": "Sunita Rao", "role": "Dairy supervisor", "permissions": ["home", "collection", "inventory"]},
    {"name": "Vikram Joshi", "role": "Delivery coordinator", "permissions": ["home", "sales", "customer"]},
]
for t in team_data:
    TeamMember.objects.get_or_create(dairy=dairy, name=t["name"], defaults=t)
print(f"Team members: {TeamMember.objects.count()}")

team_qs = list(TeamMember.objects.filter(dairy=dairy))
tasks_data = [
    {"title": "Morning milk collection round", "module": "collection", "assignee": team_qs[0], "due": "Today 8:00 AM", "status": "In progress"},
    {"title": "Prepare customer invoices", "module": "sales", "assignee": team_qs[1], "due": "Today 5:00 PM", "status": "Not started"},
    {"title": "Stock quality check", "module": "inventory", "assignee": team_qs[2], "due": "Tomorrow 10:00 AM", "status": "Not started"},
    {"title": "Route planning for deliveries", "module": "sales", "assignee": team_qs[3], "due": "Today 6:00 PM", "status": "Needs review"},
]
for t in tasks_data:
    Task.objects.get_or_create(dairy=dairy, 
        title=t["title"], module=t["module"],
        defaults={"assignee": t["assignee"], "due": t["due"], "status": t["status"]}
    )
print(f"Tasks: {Task.objects.count()}")


# Subscriptions: give the first customers a regular daily milk plan.
from dairy.models import Subscription

milk = Product.objects.filter(dairy=dairy, name__icontains="milk").order_by("id").first()
if milk:
    routes = ["Route 1", "Route 1", "Route 2", "Route 2", "Route 3"]
    for index, customer in enumerate(Customer.objects.filter(dairy=dairy).order_by("id")[:5]):
        if not customer.route:
            customer.route = routes[index]
            customer.save(update_fields=["route"])
        Subscription.objects.get_or_create(dairy=dairy, 
            customer=customer, product=milk,
            defaults={
                "quantity": [1, 2, 1.5, 1, 3][index],
                "schedule": ["daily", "daily", "mon_sat", "alternate", "daily"][index],
                "start_date": date.today() - timedelta(days=30),
            },
        )
print(f"Subscriptions: {Subscription.objects.count()}")

# Demo logins for LOCAL DEVELOPMENT ONLY. Never run this seed on production.
# Phone numbers: platform super admin 9000000000 (no dairy), owner 9000000001, accountant 9000000002, collection operator
# 9000000003, delivery staff 9000000004, customer (Ramesh Patel) 9876543210.
# Password: SEED_DEMO_PASSWORD env var, or "Demo@12345" by default.
from django.contrib.auth.models import User
from dairy.models import UserProfile

DEMO_PASSWORD = os.environ.get("SEED_DEMO_PASSWORD", "Demo@12345")
if not User.objects.filter(username="9000000000").exists():
    admin_user = User.objects.create_user(
        username="9000000000", password=DEMO_PASSWORD, first_name="Platform Admin",
        is_staff=True, is_superuser=True,
    )
    UserProfile.objects.create(user=admin_user, dairy=None, phone="9000000000", role="superadmin")

demo_accounts = [
    ("9000000001", "Demo Owner", "owner", None),
    ("9000000002", "Demo Accountant", "accountant", None),
    ("9000000003", "Demo Collection Operator", "collection", None),
    ("9000000004", "Demo Delivery Staff", "delivery", None),
    ("9876543210", "Ramesh Patel", "customer", Customer.objects.filter(dairy=dairy, phone="9876543210").first()),
]
for phone, name, role, customer in demo_accounts:
    if User.objects.filter(username=phone).exists():
        continue
    user = User.objects.create_user(
        username=phone, password=DEMO_PASSWORD, first_name=name,
    )
    UserProfile.objects.create(user=user, dairy=dairy, phone=phone, role=role, customer=customer)
print(f"Demo logins: {UserProfile.objects.count()}")

print("\nSeeding complete! You can now explore the dashboard.")
