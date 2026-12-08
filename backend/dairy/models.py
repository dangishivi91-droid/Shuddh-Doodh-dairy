from django.db import models


class Customer(models.Model):
    name = models.CharField(max_length=100)
    phone = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)
    joined_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class Vendor(models.Model):
    name = models.CharField(max_length=100)
    phone = models.CharField(max_length=20, blank=True)
    village = models.CharField(max_length=100, blank=True)
    milk_type = models.CharField(max_length=30, blank=True)
    joined_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class CollectionRecord(models.Model):
    class Shift(models.TextChoices):
        MORNING = "Morning", "Morning"
        EVENING = "Evening", "Evening"

    class QualityResult(models.TextChoices):
        PASSED = "Passed", "Passed"
        REVIEW = "Needs review", "Needs review"
        REJECTED = "Rejected", "Rejected"

    vendor = models.ForeignKey(
        Vendor, on_delete=models.PROTECT, related_name="collections"
    )
    date = models.DateField()
    shift = models.CharField(max_length=10, choices=Shift.choices)
    milk_type = models.CharField(max_length=30)
    quantity = models.DecimalField(max_digits=10, decimal_places=2)
    fat = models.DecimalField(max_digits=5, decimal_places=2)
    snf = models.DecimalField(max_digits=5, decimal_places=2)
    temperature = models.DecimalField(max_digits=5, decimal_places=2)
    result = models.CharField(
        max_length=20, choices=QualityResult.choices, default=QualityResult.PASSED
    )
    rate_per_litre = models.DecimalField(
        max_digits=10, decimal_places=2, default=0
    )

    def __str__(self):
        return f"{self.vendor.name} - {self.date} - {self.quantity} L"


class Product(models.Model):
    name = models.CharField(max_length=100)
    category = models.CharField(max_length=60, blank=True)
    unit = models.CharField(max_length=20, default="unit")
    opening_stock = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    reorder_at = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    purchase_rate = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    sale_rate = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class Delivery(models.Model):
    class Status(models.TextChoices):
        DELIVERED = "Delivered", "Delivered"
        EXTRA = "Extra", "Extra"
        SKIPPED = "Skipped", "Skipped"
        CANCELLED = "Cancelled", "Cancelled"

    customer = models.ForeignKey(
        Customer, on_delete=models.PROTECT, related_name="deliveries"
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    date = models.DateField()
    quantity = models.DecimalField(max_digits=10, decimal_places=2)
    area = models.CharField(max_length=100, blank=True)
    route = models.CharField(max_length=100, blank=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.DELIVERED
    )

    def __str__(self):
        return f"{self.customer.name} - {self.date}"


class StockMovement(models.Model):
    class MovementType(models.TextChoices):
        PURCHASE = "Purchase", "Purchase"
        SALE = "Sale", "Sale"
        PRODUCTION = "Production", "Production"
        WASTAGE = "Wastage", "Wastage"
        ADJUSTMENT = "Adjustment", "Adjustment"

    product = models.ForeignKey(
        Product, on_delete=models.PROTECT, related_name="movements"
    )
    date = models.DateField()
    movement_type = models.CharField(max_length=20, choices=MovementType.choices)
    quantity = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.CharField(max_length=255, blank=True)

    def __str__(self):
        return f"{self.product.name} - {self.movement_type}"


class FinanceTransaction(models.Model):
    class TransactionType(models.TextChoices):
        SALE_INVOICE = "Sale invoice", "Sale invoice"
        CUSTOMER_RECEIPT = "Customer receipt", "Customer receipt"
        VENDOR_BILL = "Vendor bill", "Vendor bill"
        VENDOR_PAYMENT = "Vendor payment", "Vendor payment"
        EXPENSE = "Expense", "Expense"

    class PaymentMethod(models.TextChoices):
        CASH = "Cash", "Cash"
        UPI = "UPI", "UPI"
        BANK = "Bank", "Bank"

    date = models.DateField()
    transaction_type = models.CharField(max_length=30, choices=TransactionType.choices)
    party = models.CharField(max_length=100)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(
        max_length=10, choices=PaymentMethod.choices, blank=True
    )
    note = models.CharField(max_length=255, blank=True)

    def __str__(self):
        return f"{self.transaction_type} - {self.amount}"


class TeamMember(models.Model):
    name = models.CharField(max_length=100)
    role = models.CharField(max_length=60)
    is_active = models.BooleanField(default=True)
    # Example: ["home", "collection", "sales"]
    permissions = models.JSONField(default=list, blank=True)

    def __str__(self):
        return self.name


class Task(models.Model):
    class Status(models.TextChoices):
        NOT_STARTED = "Not started", "Not started"
        IN_PROGRESS = "In progress", "In progress"
        NEEDS_REVIEW = "Needs review", "Needs review"
        COMPLETE = "Complete", "Complete"

    title = models.CharField(max_length=150)
    module = models.CharField(max_length=30)
    assignee = models.ForeignKey(
        TeamMember, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="tasks"
    )
    due = models.CharField(max_length=60, blank=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.NOT_STARTED
    )

    def __str__(self):
        return self.title


class UserProfile(models.Model):
    """Role and contact details for a login account.

    The Django ``User.username`` stores the normalised mobile number, so
    people sign in with phone + password.
    """

    class Role(models.TextChoices):
        OWNER = "owner", "Dairy owner"
        MANAGER = "manager", "Manager"
        ACCOUNTANT = "accountant", "Accountant"
        COLLECTION = "collection", "Collection operator"
        DELIVERY = "delivery", "Delivery staff"
        CUSTOMER = "customer", "Customer"
        VENDOR = "vendor", "Vendor"

    user = models.OneToOneField(
        "auth.User", on_delete=models.CASCADE, related_name="profile"
    )
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.CUSTOMER)
    phone = models.CharField(max_length=20, unique=True)
    customer = models.OneToOneField(
        Customer, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="account",
    )
    vendor = models.OneToOneField(
        Vendor, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="account",
    )
    preferred_language = models.CharField(max_length=10, default="en")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.phone} ({self.role})"
