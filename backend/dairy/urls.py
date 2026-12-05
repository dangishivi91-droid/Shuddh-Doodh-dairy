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
    api_home,
)
from .auth_views import login_view, logout_view, register, user_profile
router = DefaultRouter()
router.register("customers", CustomerViewSet)
router.register("vendors", VendorViewSet)
router.register("collections", CollectionRecordViewSet)
router.register("products", ProductViewSet)
router.register("deliveries", DeliveryViewSet)
router.register("stock-movements", StockMovementViewSet)
router.register("transactions", FinanceTransactionViewSet)
router.register("team-members", TeamMemberViewSet)
router.register("tasks", TaskViewSet)

urlpatterns = [
    path("", api_home, name="api-home"),
    path("auth/register/", register, name="auth-register"),
    path("auth/login/", login_view, name="auth-login"),
    path("auth/logout/", logout_view, name="auth-logout"),
    path("auth/profile/", user_profile, name="auth-profile"),
    path("", include(router.urls)),
]