from rest_framework.routers import DefaultRouter
from django.urls import include, path

from .views import (
    CollectionRecordViewSet,
    CustomerViewSet,
    DeliveryViewSet,
    FinanceTransactionViewSet,
    ProductViewSet,
    StockMovementViewSet,
    TaskViewSet,
    TeamMemberViewSet,
    VendorViewSet,
    AuditLogViewSet,
    RateRuleViewSet,
    VendorPaymentViewSet,
    vendor_payables,
    InvoiceViewSet,
    PaymentViewSet,
    SubscriptionViewSet,
    api_home,
    outstanding_ageing,
    ProductionBatchViewSet,
    StockCountViewSet,
    stock_summary,
    my_notifications,
    mark_notifications_read,
)
from .finance_views import (
    ExpenseCategoryViewSet,
    ExpenseViewSet,
    accounts,
    daily_closing,
    dashboard_series,
    finance_overview,
    report,
    report_list,
)
from .branches import StockLocationViewSet, StockTransferViewSet, location_stock
from .adjustments import CreditNoteViewSet
from .reminders import PaymentReminderViewSet
from .importing import PartyDocumentViewSet, import_csv
from .portal import (
    PriceRuleViewSet,
    ServiceRequestViewSet,
    my_requests,
    my_supply,
    vendor_login,
)
from .auth_views import (
    change_password,
    login_view,
    logout_view,
    my_account,
    my_sessions,
    otp_login,
    otp_request,
    password_reset,
    staff_account,
    register,
    staff_accounts,
    user_profile,
)
from .platform_views import PlatformDairyViewSet, dairy_settings, public_dairies

router = DefaultRouter()
router.register("platform/dairies", PlatformDairyViewSet, basename="platform-dairy")
router.register("customers", CustomerViewSet)
router.register("vendors", VendorViewSet)
router.register("collections", CollectionRecordViewSet)
router.register("products", ProductViewSet)
router.register("deliveries", DeliveryViewSet)
router.register("stock-movements", StockMovementViewSet)
router.register("transactions", FinanceTransactionViewSet)
router.register("team-members", TeamMemberViewSet)
router.register("tasks", TaskViewSet)
router.register("subscriptions", SubscriptionViewSet)
router.register("invoices", InvoiceViewSet)
router.register("payments", PaymentViewSet)
router.register("audit-logs", AuditLogViewSet)
router.register("rate-rules", RateRuleViewSet)
router.register("vendor-payments", VendorPaymentViewSet)
router.register("production-batches", ProductionBatchViewSet)
router.register("stock-counts", StockCountViewSet)
router.register("expense-categories", ExpenseCategoryViewSet)
router.register("expenses", ExpenseViewSet)
router.register("stock-locations", StockLocationViewSet)
router.register("stock-transfers", StockTransferViewSet)
router.register("payment-reminders", PaymentReminderViewSet)
router.register("adjustments", CreditNoteViewSet)
router.register("documents", PartyDocumentViewSet)
router.register("price-rules", PriceRuleViewSet)
router.register("service-requests", ServiceRequestViewSet)

urlpatterns = [
    path("", api_home, name="api-home"),
    path("auth/register/", register, name="auth-register"),
    path("auth/login/", login_view, name="auth-login"),
    path("auth/otp/request/", otp_request, name="auth-otp-request"),
    path("auth/otp/login/", otp_login, name="auth-otp-login"),
    path("auth/password/reset/", password_reset, name="auth-password-reset"),
    path("auth/sessions/", my_sessions, name="auth-sessions"),
    path("auth/staff/<int:pk>/", staff_account, name="auth-staff-detail"),
    path("auth/logout/", logout_view, name="auth-logout"),
    path("auth/profile/", user_profile, name="auth-profile"),
    path("auth/change-password/", change_password, name="auth-change-password"),
    path("auth/staff/", staff_accounts, name="auth-staff"),
    path("imports/<slug:kind>/", import_csv, name="import-csv"),
    path("me/", my_account, name="my-account"),
    path("me/requests/", my_requests, name="my-requests"),
    path("me/supply/", my_supply, name="my-supply"),
    path("vendors/<int:pk>/portal-login/", vendor_login, name="vendor-portal-login"),
    path("notifications/", my_notifications, name="notifications"),
    path("notifications/read/", mark_notifications_read, name="notifications-read"),
    path("dairy/", dairy_settings, name="dairy-settings"),
    path("dairies/public/", public_dairies, name="public-dairies"),
    path("reports/ageing/", outstanding_ageing, name="report-ageing"),
    path("accounts/", accounts, name="accounts"),
    path("daily-closing/", daily_closing, name="daily-closing"),
    path("reports/finance/", finance_overview, name="report-finance"),
    path("reports/series/", dashboard_series, name="report-series"),
    path("reports/list/", report_list, name="report-list"),
    path("reports/run/<slug:key>/", report, name="report-run"),
    path("reports/location-stock/", location_stock, name="report-location-stock"),
    path("reports/stock-summary/", stock_summary, name="report-stock-summary"),
    path("reports/vendor-payables/", vendor_payables, name="report-vendor-payables"),
    path("", include(router.urls)),
]