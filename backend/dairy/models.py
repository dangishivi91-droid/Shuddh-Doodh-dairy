from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone


class Dairy(models.Model):
    """A tenant: one dairy business with its own customers, stock, bills and staff."""

    class Plan(models.TextChoices):
        TRIAL = "trial", "Trial"
        BASIC = "basic", "Basic"
        PRO = "pro", "Pro"

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=60, unique=True)
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    logo_url = models.URLField(blank=True)
    gst_number = models.CharField(max_length=20, blank=True)
    timezone = models.CharField(max_length=50, default="Asia/Kolkata")
    currency = models.CharField(max_length=3, default="INR")
    default_language = models.CharField(max_length=10, default="en")
    enabled_languages = models.JSONField(default=list, blank=True)
    invoice_prefix = models.CharField(max_length=10, default="INV")
    payment_due_days = models.PositiveSmallIntegerField(default=10)
    allow_negative_stock = models.BooleanField(
        default=False, help_text="If off, production and manual stock-outs cannot take stock below zero.",
    )
    plan = models.CharField(max_length=10, choices=Plan.choices, default=Plan.TRIAL)
    subscription_ends_on = models.DateField(null=True, blank=True)
    grace_days = models.PositiveSmallIntegerField(default=7)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = "dairies"

    def __str__(self):
        return self.name

    tax_enabled = models.BooleanField(default=False, help_text="Add each product's tax % to bills.")
    late_fee_amount = models.DecimalField(max_digits=8, decimal_places=2, default=0, help_text="0 = no late fee.")
    late_fee_after_days = models.PositiveSmallIntegerField(default=7)
    reminder_days_before = models.PositiveSmallIntegerField(default=0, help_text="0 = no early reminder.")
    reminder_on_due_date = models.BooleanField(default=True)
    reminder_repeat_days = models.PositiveSmallIntegerField(default=7, help_text="Overdue repeat; 0 = off.")
    request_cutoff_hour = models.PositiveSmallIntegerField(
        default=20, help_text="Customers may ask for tomorrow only before this hour today.")

    @property
    def is_usable(self):
        """False when suspended, or when the SaaS plan ended more than grace_days ago."""
        from datetime import date, timedelta
        if not self.is_active:
            return False
        if self.subscription_ends_on and date.today() > self.subscription_ends_on + timedelta(days=self.grace_days):
            return False
        return True


def dairy_fk(related_name="+", null=False):
    return models.ForeignKey(
        Dairy, on_delete=models.PROTECT, related_name=related_name,
        null=null, blank=null, db_index=True,
    )


class Customer(models.Model):
    dairy = dairy_fk(null=False)
    route_sequence = models.PositiveIntegerField(default=0, help_text="Stop order on the route.")

    class CustomerType(models.TextChoices):
        HOUSEHOLD = "household", "Household"
        SHOP = "shop", "Shop"
        HOTEL = "hotel", "Hotel"
        RESTAURANT = "restaurant", "Restaurant"
        OFFICE = "office", "Office"
        INSTITUTION = "institution", "Institution"
        WHOLESALE = "wholesale", "Wholesale"
        OTHER = "other", "Other"

    name = models.CharField(max_length=100)
    phone = models.CharField(max_length=20, blank=True)
    whatsapp = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    area = models.CharField(max_length=100, blank=True)
    route = models.CharField(max_length=100, blank=True)
    customer_type = models.CharField(
        max_length=20, choices=CustomerType.choices, default=CustomerType.HOUSEHOLD
    )
    delivery_instructions = models.CharField(max_length=255, blank=True)
    opening_balance = models.DecimalField(
        max_digits=12, decimal_places=2, default=0,
        help_text="Amount the customer already owed when added (negative = advance).",
    )
    joined_on = models.DateField(null=True, blank=True)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    billing_cycle = models.CharField(
        max_length=12, default="monthly",
        choices=[("weekly", "Weekly"), ("fortnightly", "Fortnightly"), ("monthly", "Monthly")])
    preferred_payment_method = models.CharField(
        max_length=10, blank=True,
        choices=[("cash", "Cash"), ("upi", "UPI"), ("bank", "Bank transfer"), ("cheque", "Cheque")])
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class Vendor(models.Model):
    dairy = dairy_fk(null=False)

    class Category(models.TextChoices):
        FARMER = "farmer", "Individual farmer"
        SUPPLIER = "supplier", "Milk supplier"
        CENTRE = "centre", "Collection centre"
        BULK = "bulk", "Bulk supplier"
        OTHER = "other", "Other"

    class PaymentCycle(models.TextChoices):
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        FORTNIGHTLY = "fortnightly", "Fortnightly"
        MONTHLY = "monthly", "Monthly"

    name = models.CharField(max_length=100)
    phone = models.CharField(max_length=20, blank=True)
    whatsapp = models.CharField(max_length=20, blank=True)
    village = models.CharField(max_length=100, blank=True)
    address = models.TextField(blank=True)
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.FARMER)
    milk_type = models.CharField(max_length=30, blank=True)
    payment_cycle = models.CharField(
        max_length=20, choices=PaymentCycle.choices, default=PaymentCycle.WEEKLY
    )
    bank_account = models.CharField(max_length=30, blank=True)
    bank_ifsc = models.CharField(max_length=15, blank=True)
    upi_id = models.CharField(max_length=60, blank=True)
    opening_balance = models.DecimalField(
        max_digits=12, decimal_places=2, default=0,
        help_text="Amount the dairy already owed this vendor when added.",
    )
    notes = models.TextField(blank=True)
    joined_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class RateRule(models.Model):
    """How much the dairy pays per litre/kg for vendor milk.

    The most specific active rule wins: vendor + milk type, then vendor,
    then milk type, then the dairy-wide rule; the newest effective date wins.
    """

    class Method(models.TextChoices):
        FIXED = "fixed", "Fixed rate per litre"
        FAT = "fat", "Fat based (rate x fat %)"
        FAT_SNF = "fat_snf", "Fat + SNF formula"
        SLAB = "slab", "Slab chart"

    dairy = dairy_fk(null=False)
    name = models.CharField(max_length=100)
    vendor = models.ForeignKey(
        Vendor, null=True, blank=True, on_delete=models.CASCADE, related_name="rate_rules",
        help_text="Empty = applies to all vendors.",
    )
    milk_type = models.CharField(max_length=30, blank=True, help_text="Empty = any milk type.")
    method = models.CharField(max_length=10, choices=Method.choices, default=Method.FIXED)
    fixed_rate = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    fat_rate = models.DecimalField(max_digits=10, decimal_places=3, default=0,
                                   help_text="Rupees per 1% fat per litre.")
    snf_rate = models.DecimalField(max_digits=10, decimal_places=3, default=0,
                                   help_text="Rupees per 1% SNF per litre.")
    # [{"fat_min": 3.0, "fat_max": 3.5, "snf_min": 8.0, "rate": 38}, ...]
    slabs = models.JSONField(default=list, blank=True)
    min_fat = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    min_snf = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    deduction_per_litre = models.DecimalField(
        max_digits=8, decimal_places=2, default=0,
        help_text="Cut per litre when fat or SNF is below the minimum.",
    )
    bonus_per_litre = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class CollectionRecord(models.Model):
    dairy = dairy_fk(null=False)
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
    unit = models.CharField(max_length=5, choices=[("L", "Litre"), ("kg", "Kg")], default="L")
    clr = models.DecimalField("CLR", max_digits=5, decimal_places=2, null=True, blank=True)
    gross_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    deduction = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    bonus = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    net_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    rate_rule = models.ForeignKey(
        RateRule, null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
        help_text="Rule used at the time of collection; later rule changes never recalculate this.",
    )
    rate_source = models.CharField(max_length=10, default="rule")  # rule / manual / none
    remarks = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True, null=True)

    def __str__(self):
        return f"{self.vendor.name} - {self.date} - {self.quantity} L"


class Product(models.Model):
    dairy = dairy_fk(null=False)
    name = models.CharField(max_length=100)
    category = models.CharField(max_length=60, blank=True)
    unit = models.CharField(max_length=20, default="unit")
    opening_stock = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    reorder_at = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    purchase_rate = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    sale_rate = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    sku = models.CharField(max_length=40, blank=True)
    description = models.CharField(max_length=255, blank=True)
    image_url = models.URLField(blank=True)
    tax_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    track_inventory = models.BooleanField(default=True)
    raw_milk_type = models.CharField(
        max_length=30, blank=True,
        help_text="Set for raw milk stock (e.g. 'Cow milk'); accepted collections are added here.",
    )
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class Delivery(models.Model):
    dairy = dairy_fk(null=False)
    class Status(models.TextChoices):
        PENDING = "Pending", "Pending"
        DELIVERED = "Delivered", "Delivered"
        EXTRA = "Extra", "Extra delivery"
        NOT_DELIVERED = "Not delivered", "Not delivered"
        ABSENT = "Customer absent", "Customer absent"
        SKIPPED = "Skipped", "Skipped"
        RETURNED = "Returned", "Returned"
        CANCELLED = "Cancelled", "Cancelled"

    # Only these statuses are billed; everything else is never charged.
    BILLABLE = (Status.DELIVERED, Status.EXTRA)

    customer = models.ForeignKey(
        Customer, on_delete=models.PROTECT, related_name="deliveries"
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    subscription = models.ForeignKey(
        "Subscription", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="deliveries",
    )
    date = models.DateField()
    planned_quantity = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    quantity = models.DecimalField(
        max_digits=10, decimal_places=2, help_text="Actually delivered quantity."
    )
    returned_quantity = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    rate = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        help_text="Rate used for this delivery; kept even if product price changes later.",
    )
    area = models.CharField(max_length=100, blank=True)
    route = models.CharField(max_length=100, blank=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.DELIVERED
    )
    reason = models.CharField(max_length=255, blank=True)
    delivered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="+",
    )
    updated_at = models.DateTimeField(auto_now=True, null=True)
    invoice = models.ForeignKey(
        "Invoice", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="deliveries",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["subscription", "date"], name="one_delivery_per_subscription_day"
            ),
        ]

    @property
    def billable_amount(self):
        if self.status not in self.BILLABLE:
            return Decimal("0")
        return (self.quantity or Decimal("0")) * (self.rate or Decimal("0"))

    def __str__(self):
        return f"{self.customer.name} - {self.date}"


class StockMovement(models.Model):
    dairy = dairy_fk(null=False)

    class MovementType(models.TextChoices):
        PURCHASE = "Purchase", "Purchase / milk received"
        SALE = "Sale", "Sale / delivered"
        PRODUCTION = "Production", "Produced"
        CONSUMPTION = "Consumption", "Used in production"
        RETURN = "Return", "Returned by customer"
        WASTAGE = "Wastage", "Wastage / spoiled"
        ADJUSTMENT = "Adjustment", "Adjustment (+/-)"

    # +1 adds to stock, -1 removes. Adjustment quantity carries its own sign.
    SIGN = {
        "Purchase": 1, "Production": 1, "Return": 1, "Adjustment": 1,
        "Sale": -1, "Wastage": -1, "Consumption": -1,
    }

    class Source(models.TextChoices):
        MANUAL = "manual", "Manual entry"
        COLLECTION = "collection", "Milk collection"
        DELIVERY = "delivery", "Delivery"
        PRODUCTION = "production", "Production batch"
        STOCK_COUNT = "stock_count", "Stock count"

    product = models.ForeignKey(
        Product, on_delete=models.PROTECT, related_name="movements"
    )
    date = models.DateField()
    movement_type = models.CharField(max_length=20, choices=MovementType.choices)
    quantity = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.CharField(max_length=255, blank=True)
    source = models.CharField(max_length=20, choices=Source.choices, default=Source.MANUAL)
    collection = models.ForeignKey(
        "CollectionRecord", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    delivery = models.ForeignKey(
        "Delivery", null=True, blank=True, on_delete=models.SET_NULL, related_name="stock_movements"
    )
    batch = models.ForeignKey(
        "ProductionBatch", null=True, blank=True, on_delete=models.PROTECT, related_name="movements"
    )
    stock_count = models.ForeignKey(
        "StockCount", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True, null=True)

    @property
    def signed_quantity(self):
        return self.quantity * self.SIGN.get(self.movement_type, 1)

    def __str__(self):
        return f"{self.product.name} - {self.movement_type}"


class FinanceTransaction(models.Model):
    dairy = dairy_fk(null=False)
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
    dairy = dairy_fk(null=False)
    name = models.CharField(max_length=100)
    role = models.CharField(max_length=60)
    is_active = models.BooleanField(default=True)
    # Example: ["home", "collection", "sales"]
    permissions = models.JSONField(default=list, blank=True)

    def __str__(self):
        return self.name


class Task(models.Model):
    dairy = dairy_fk(null=False)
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
        SUPERADMIN = "superadmin", "Platform super admin"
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
    dairy = models.ForeignKey(
        Dairy, null=True, blank=True, on_delete=models.PROTECT, related_name="members",
        help_text="Empty only for platform super admins.",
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
    # Actions this person may not do, e.g. "billing.void". Owners are never restricted.
    denied_actions = models.JSONField(default=list, blank=True)
    # Delivery staff see only these routes; empty = all routes.
    assigned_routes = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.phone} ({self.role})"



class Subscription(models.Model):
    dairy = dairy_fk(null=False)
    class Schedule(models.TextChoices):
        DAILY = "daily", "Every day"
        MON_SAT = "mon_sat", "Monday to Saturday"
        WEEKDAYS = "weekdays", "Selected weekdays"
        ALTERNATE = "alternate", "Alternate days"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        PAUSED = "paused", "Paused"
        CANCELLED = "cancelled", "Cancelled"

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="subscriptions")
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    quantity = models.DecimalField(max_digits=10, decimal_places=2)
    rate = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        help_text="Customer-specific rate. Empty = product selling price.",
    )
    schedule = models.CharField(max_length=20, choices=Schedule.choices, default=Schedule.DAILY)
    # 0 = Monday ... 6 = Sunday, used when schedule is "weekdays".
    weekdays = models.JSONField(default=list, blank=True)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.customer.name} - {self.product.name} {self.quantity}"


class SubscriptionPause(models.Model):
    subscription = models.ForeignKey(Subscription, on_delete=models.CASCADE, related_name="pauses")
    from_date = models.DateField()
    to_date = models.DateField()
    reason = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class Invoice(models.Model):
    dairy = dairy_fk(null=False)
    class Status(models.TextChoices):
        POSTED = "posted", "Posted"
        VOID = "void", "Void"

    number = models.CharField(max_length=30)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="invoices")
    period_start = models.DateField()
    period_end = models.DateField()
    invoice_date = models.DateField()
    due_date = models.DateField()
    previous_balance = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    net_payable = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.POSTED)
    void_reason = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["dairy", "number"], name="invoice_number_unique_per_dairy"),
        ]

    def __str__(self):
        return self.number


class InvoiceItem(models.Model):
    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey(Product, null=True, blank=True, on_delete=models.PROTECT)
    kind = models.CharField(max_length=10, default="item")  # item / discount / tax
    description = models.CharField(max_length=150, blank=True)
    quantity = models.DecimalField(max_digits=12, decimal_places=2)
    rate = models.DecimalField(max_digits=10, decimal_places=2)
    amount = models.DecimalField(max_digits=12, decimal_places=2)


class Payment(models.Model):
    dairy = dairy_fk(null=False)
    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI"
        BANK = "bank", "Bank transfer"
        CHEQUE = "cheque", "Cheque"
        ONLINE = "online", "Online gateway"

    class Status(models.TextChoices):
        POSTED = "posted", "Posted"
        REVERSED = "reversed", "Reversed"

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="payments")
    date = models.DateField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=10, choices=Method.choices, default=Method.CASH)
    reference = models.CharField(
        max_length=100, null=True, blank=True,
        help_text="UPI/bank/cheque reference; unique per dairy to stop double posting.",
    )
    idempotency_key = models.CharField(max_length=100, null=True, blank=True, unique=True)
    note = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.POSTED)
    reverse_reason = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["dairy", "reference"], name="payment_reference_unique_per_dairy"),
        ]


class PaymentAllocation(models.Model):
    payment = models.ForeignKey(Payment, on_delete=models.CASCADE, related_name="allocations")
    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name="allocations")
    amount = models.DecimalField(max_digits=12, decimal_places=2)


class LedgerEntry(models.Model):
    """Customer ledger. Debit = customer owes more, credit = customer paid/was credited.

    Rows are never edited or deleted; corrections are new reversing rows.
    """
    dairy = dairy_fk(null=False)

    class EntryType(models.TextChoices):
        INVOICE = "invoice", "Invoice"
        INVOICE_VOID = "invoice_void", "Invoice void"
        PAYMENT = "payment", "Payment"
        PAYMENT_REVERSAL = "payment_reversal", "Payment reversal"
        ADJUSTMENT = "adjustment", "Adjustment"

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="ledger")
    date = models.DateField()
    entry_type = models.CharField(max_length=20, choices=EntryType.choices)
    debit = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    credit = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    invoice = models.ForeignKey(Invoice, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    payment = models.ForeignKey(Payment, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["date", "id"]


class AuditLog(models.Model):
    dairy = dairy_fk(null=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    action = models.CharField(max_length=60)
    object_type = models.CharField(max_length=60)
    object_id = models.CharField(max_length=40)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]



class VendorPayment(models.Model):
    class Kind(models.TextChoices):
        PAYMENT = "payment", "Payment"
        ADVANCE = "advance", "Advance"

    class Status(models.TextChoices):
        POSTED = "posted", "Posted"
        REVERSED = "reversed", "Reversed"

    dairy = dairy_fk(null=False)
    vendor = models.ForeignKey(Vendor, on_delete=models.PROTECT, related_name="payments")
    date = models.DateField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.PAYMENT)
    method = models.CharField(max_length=10, default="cash")  # cash / upi / bank / cheque
    reference = models.CharField(max_length=100, blank=True)
    period_start = models.DateField(null=True, blank=True)
    period_end = models.DateField(null=True, blank=True)
    note = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.POSTED)
    reverse_reason = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)


class VendorLedgerEntry(models.Model):
    """Append-only vendor account. ``payable`` = dairy owes more, ``paid`` = dairy paid."""

    class EntryType(models.TextChoices):
        COLLECTION = "collection", "Milk collection"
        CORRECTION = "correction", "Collection correction"
        PAYMENT = "payment", "Payment"
        ADVANCE = "advance", "Advance"
        PAYMENT_REVERSAL = "payment_reversal", "Payment reversal"
        ADJUSTMENT = "adjustment", "Adjustment"

    dairy = dairy_fk(null=False)
    vendor = models.ForeignKey(Vendor, on_delete=models.PROTECT, related_name="ledger")
    date = models.DateField()
    entry_type = models.CharField(max_length=20, choices=EntryType.choices)
    payable = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    paid = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    collection = models.ForeignKey(
        CollectionRecord, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    payment = models.ForeignKey(
        VendorPayment, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["date", "id"]



class ProductionBatch(models.Model):
    """Milk turned into curd, paneer, ghee etc. Yield is recorded per batch, never assumed."""

    dairy = dairy_fk(null=False)
    batch_no = models.CharField(max_length=30)
    date = models.DateField()
    input_product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    input_quantity = models.DecimalField(max_digits=10, decimal_places=2)
    output_product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    output_quantity = models.DecimalField(max_digits=10, decimal_places=2)
    wastage_quantity = models.DecimalField(
        max_digits=10, decimal_places=2, default=0, help_text="Output product lost/spoiled in this batch."
    )
    operator = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    notes = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["dairy", "batch_no"], name="batch_no_unique_per_dairy"),
        ]

    @property
    def yield_ratio(self):
        if not self.input_quantity:
            return None
        return round(self.output_quantity / self.input_quantity, 4)


class StockCount(models.Model):
    """Physical count compared with the system; approved counts post an adjustment."""

    class Status(models.TextChoices):
        PENDING = "pending", "Waiting for approval"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    dairy = dairy_fk(null=False)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    date = models.DateField()
    system_quantity = models.DecimalField(max_digits=10, decimal_places=2)
    counted_quantity = models.DecimalField(max_digits=10, decimal_places=2)
    variance = models.DecimalField(max_digits=10, decimal_places=2)
    reason = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    counted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)


class Notification(models.Model):
    """In-app message for one person. SMS/WhatsApp can be sent from the same rows later."""

    dairy = dairy_fk(null=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=40)
    title = models.CharField(max_length=140)
    body = models.CharField(max_length=255, blank=True)
    link = models.CharField(max_length=120, blank=True)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["user", "is_read"])]


class Account(models.Model):
    """Money account per kind. Customer receipts, vendor payments and expenses move it."""

    class Kind(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI / online"
        BANK = "bank", "Bank / cheque"

    dairy = dairy_fk(null=False)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    opening_balance = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["dairy", "kind"], name="account_kind_unique_per_dairy")]


class ExpenseCategory(models.Model):
    dairy = dairy_fk(null=False)
    name = models.CharField(max_length=60)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["dairy", "name"], name="expense_category_unique_per_dairy")]
        ordering = ["name"]


class Expense(models.Model):
    class Status(models.TextChoices):
        POSTED = "posted", "Posted"
        VOID = "void", "Void"

    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI"
        BANK = "bank", "Bank transfer"
        CHEQUE = "cheque", "Cheque"

    dairy = dairy_fk(null=False)
    date = models.DateField()
    category = models.ForeignKey(ExpenseCategory, on_delete=models.PROTECT, related_name="expenses")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=10, choices=Method.choices, default=Method.CASH)
    payee = models.CharField(max_length=100, blank=True)
    notes = models.CharField(max_length=255, blank=True)
    attachment = models.FileField(upload_to="expenses/", blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.POSTED)
    void_reason = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)


class DailyClosing(models.Model):
    """Snapshot of a day's stock and money. Closing again adds a new revision; nothing is overwritten."""

    dairy = dairy_fk(null=False)
    date = models.DateField()
    revision = models.PositiveIntegerField(default=1)
    snapshot = models.JSONField()
    counted = models.JSONField(default=dict, blank=True)
    notes = models.CharField(max_length=500, blank=True)
    closed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["dairy", "date", "revision"], name="closing_revision_unique"),
        ]
        ordering = ["-date", "-revision"]


class PriceRule(models.Model):
    """Special selling price for a customer, route or area, valid between dates."""

    dairy = dairy_fk(null=False)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="price_rules")
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    route = models.CharField(max_length=100, blank=True)
    area = models.CharField(max_length=100, blank=True)
    min_quantity = models.DecimalField(max_digits=10, decimal_places=2, default=0, help_text="Bulk price from this quantity.")
    rate = models.DecimalField(max_digits=10, decimal_places=2)
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["product_id", "-effective_from", "-id"]


class ServiceRequest(models.Model):
    """Something a customer asks for. Nothing changes until staff approve it."""

    class Kind(models.TextChoices):
        PAUSE = "pause", "Pause delivery"
        QUANTITY = "quantity", "Change daily quantity"
        EXTRA = "extra", "Extra product"
        ADDRESS = "address", "Change address"
        COMPLAINT = "complaint", "Complaint"

    class Status(models.TextChoices):
        PENDING = "pending", "Waiting"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    dairy = dairy_fk(null=False)
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="requests")
    kind = models.CharField(max_length=12, choices=Kind.choices)
    subscription = models.ForeignKey(Subscription, null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    product = models.ForeignKey(Product, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    quantity = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    from_date = models.DateField(null=True, blank=True)
    to_date = models.DateField(null=True, blank=True)
    message = models.CharField(max_length=500, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    response = models.CharField(max_length=255, blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class PartyDocument(models.Model):
    dairy = dairy_fk(null=False)
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.CASCADE, related_name="documents")
    vendor = models.ForeignKey(Vendor, null=True, blank=True, on_delete=models.CASCADE, related_name="documents")
    title = models.CharField(max_length=100)
    file = models.FileField(upload_to="documents/")
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)


class StockLocation(models.Model):
    """A branch or store other than the main location."""

    dairy = dairy_fk(null=False)
    name = models.CharField(max_length=80)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class StockTransfer(models.Model):
    dairy = dairy_fk(null=False)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="transfers")
    # Empty location = main.
    from_location = models.ForeignKey(StockLocation, null=True, blank=True, on_delete=models.PROTECT, related_name="sent")
    to_location = models.ForeignKey(StockLocation, null=True, blank=True, on_delete=models.PROTECT, related_name="received")
    quantity = models.DecimalField(max_digits=10, decimal_places=2)
    date = models.DateField(blank=True)
    note = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=10, default="posted")  # posted / reversed
    reverse_reason = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)


class PaymentReminder(models.Model):
    dairy = dairy_fk(null=False)
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="reminders")
    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name="reminders")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    sent_on = models.DateField()
    channel = models.CharField(max_length=10, default="in_app")  # in_app / no_login
    stage = models.CharField(max_length=10, default="overdue")  # before / due / overdue


class AuthSession(models.Model):
    """One signed-in device."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="auth_sessions")
    key_hash = models.CharField(max_length=64, unique=True)
    device = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    last_seen = models.DateTimeField(default=timezone.now)


class OtpCode(models.Model):
    phone = models.CharField(max_length=15, db_index=True)
    purpose = models.CharField(max_length=10)
    code_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class Adjustment(models.Model):
    """Credit note, extra charge, late fee or refund."""

    KINDS = [("credit", "Credit note"), ("debit", "Extra charge"), ("late_fee", "Late fee"), ("refund", "Refund")]

    dairy = dairy_fk(null=False)
    number = models.CharField(max_length=20)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="adjustments")
    invoice = models.ForeignKey(Invoice, null=True, blank=True, on_delete=models.PROTECT, related_name="adjustments")
    payment = models.ForeignKey(Payment, null=True, blank=True, on_delete=models.PROTECT, related_name="refunds")
    kind = models.CharField(max_length=10, choices=KINDS)
    date = models.DateField(blank=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=10, blank=True)
    reason = models.CharField(max_length=255)
    status = models.CharField(max_length=10, default="posted")  # posted / reversed
    reverse_reason = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

