"""Role-based API permissions.

Every staff ViewSet declares ``read_roles`` and ``write_roles``. Owners and
managers can do everything. Customers and vendors never reach the staff
ViewSets; they use the self-service ``/api/me/`` endpoint instead.
"""
from rest_framework.permissions import SAFE_METHODS, BasePermission

FULL_ACCESS_ROLES = {"owner", "manager"}
STAFF_ROLES = {"owner", "manager", "accountant", "collection", "delivery"}

# What an owner can switch off for a staff member.
ACTIONS = ("view", "create", "edit", "approve", "void")
MODULES = {
    "customers": ("CustomerViewSet", "PartyDocumentViewSet", "import_csv"),
    "vendors": ("VendorViewSet", "vendor_login"),
    "procurement": ("CollectionRecordViewSet",),
    "deliveries": ("DeliveryViewSet",),
    "requests": ("ServiceRequestViewSet",),
    "billing": ("SubscriptionViewSet", "InvoiceViewSet", "PaymentReminderViewSet", "outstanding_ageing",
                "CreditNoteViewSet"),
    "payments": ("PaymentViewSet", "VendorPaymentViewSet", "vendor_payables"),
    "rates": ("RateRuleViewSet", "PriceRuleViewSet"),
    "inventory": ("ProductViewSet", "StockMovementViewSet", "ProductionBatchViewSet", "StockCountViewSet",
                  "StockLocationViewSet", "StockTransferViewSet", "location_stock", "stock_summary"),
    "expenses": ("ExpenseViewSet", "ExpenseCategoryViewSet", "accounts", "daily_closing",
                 "FinanceTransactionViewSet"),
    "reports": ("report", "report_list", "finance_overview", "dashboard_series"),
}
MODULE_OF = {name: module for module, names in MODULES.items() for name in names}
VERBS = {"approve": "approve", "reject": "approve", "decide": "approve", "void": "void", "reverse": "void",
         "cancel": "void", "destroy": "void", "update": "edit", "partial_update": "edit"}
ALL_PERMISSIONS = [f"{module}.{action}" for module in MODULES for action in ACTIONS]


def needed_permission(request, view):
    module = MODULE_OF.get(view.__class__.__name__)
    if module is None:
        return None
    if request.method in SAFE_METHODS:
        verb = "view"
    else:
        default = {"DELETE": "void", "PUT": "edit", "PATCH": "edit"}.get(request.method, "create")
        verb = VERBS.get(getattr(view, "action", None), default)
    return f"{module}.{verb}"


def get_role(user):
    if not user or not getattr(user, "is_authenticated", False):
        return None
    # Clerk users are explicitly allow-listed by the dairy owner.
    if user.__class__.__name__ == "ClerkUser":
        return "owner"
    profile = getattr(user, "profile", None)
    if profile is not None:
        return profile.role
    if getattr(user, "is_superuser", False):
        return "superadmin"
    return None


class RolePermission(BasePermission):
    message = "Your role does not allow this action."

    def has_permission(self, request, view):
        from .tenancy import request_dairy

        role = get_role(request.user)
        if role is None or role == "superadmin":
            return False
        dairy = request_dairy(request)
        if dairy is None:
            return False
        if not dairy.is_usable:
            self.message = "This dairy account is suspended or its plan has expired. Please contact support."
            return False
        profile = getattr(request.user, "profile", None)
        if role != "owner" and profile and needed_permission(request, view) in (profile.denied_actions or []):
            self.message = "The owner has switched off this action for you."
            return False
        if role in FULL_ACCESS_ROLES:
            return True
        allowed = getattr(view, "read_roles", set()) if request.method in SAFE_METHODS \
            else getattr(view, "write_roles", set())
        return role in allowed


class IsStaff(BasePermission):
    def has_permission(self, request, view):
        return get_role(request.user) in STAFF_ROLES


class IsOwnerOrManager(BasePermission):
    def has_permission(self, request, view):
        return get_role(request.user) in FULL_ACCESS_ROLES


class IsSuperAdmin(BasePermission):
    def has_permission(self, request, view):
        return get_role(request.user) == "superadmin"
