
from rest_framework import serializers, viewsets
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import (
    CollectionRecord,
    Customer,
    Delivery,
    FinanceTransaction,
    Product,
    StockMovement,
    Task,
    TeamMember,
    Vendor,
)


class CustomerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = "__all__"


class VendorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Vendor
        fields = "__all__"


class CollectionRecordSerializer(serializers.ModelSerializer):
    vendor_name = serializers.CharField(source="vendor.name", read_only=True)

    class Meta:
        model = CollectionRecord
        fields = "__all__"


class ProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = "__all__"


class DeliverySerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)

    class Meta:
        model = Delivery
        fields = "__all__"


class StockMovementSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)

    class Meta:
        model = StockMovement
        fields = "__all__"


class FinanceTransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = FinanceTransaction
        fields = "__all__"


class TeamMemberSerializer(serializers.ModelSerializer):
    class Meta:
        model = TeamMember
        fields = "__all__"


class TaskSerializer(serializers.ModelSerializer):
    assignee_name = serializers.CharField(
        source="assignee.name", read_only=True, allow_null=True
    )

    class Meta:
        model = Task
        fields = "__all__"


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all().order_by("name")
    serializer_class = CustomerSerializer


class VendorViewSet(viewsets.ModelViewSet):
    queryset = Vendor.objects.all().order_by("name")
    serializer_class = VendorSerializer


class CollectionRecordViewSet(viewsets.ModelViewSet):
    queryset = CollectionRecord.objects.select_related("vendor").all().order_by("-date")
    serializer_class = CollectionRecordSerializer


class ProductViewSet(viewsets.ModelViewSet):
    queryset = Product.objects.all().order_by("name")
    serializer_class = ProductSerializer


class DeliveryViewSet(viewsets.ModelViewSet):
    queryset = Delivery.objects.select_related("customer", "product").all().order_by("-date")
    serializer_class = DeliverySerializer


class StockMovementViewSet(viewsets.ModelViewSet):
    queryset = StockMovement.objects.select_related("product").all().order_by("-date")
    serializer_class = StockMovementSerializer


class FinanceTransactionViewSet(viewsets.ModelViewSet):
    queryset = FinanceTransaction.objects.all().order_by("-date")
    serializer_class = FinanceTransactionSerializer


class TeamMemberViewSet(viewsets.ModelViewSet):
    queryset = TeamMember.objects.all().order_by("name")
    serializer_class = TeamMemberSerializer


class TaskViewSet(viewsets.ModelViewSet):
    queryset = Task.objects.select_related("assignee").all().order_by("-id")
    serializer_class = TaskSerializer


@api_view(["GET"])
def api_home(request):
    return Response({
        "message": "Shuddh Doodh Dairy API is running",
        "resources": [
            "customers", "vendors", "collections", "products",
            "deliveries", "stock-movements", "transactions",
            "team-members", "tasks",
        ],
    })