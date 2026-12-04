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
    path("", include(router.urls)),
]