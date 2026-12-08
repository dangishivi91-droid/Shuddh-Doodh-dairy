from django.contrib import admin

from .models import (
    CollectionRecord, Customer, Delivery, FinanceTransaction, Product,
    StockMovement, Task, TeamMember, UserProfile, Vendor,
)

for model in (
    Customer, Vendor, CollectionRecord, Product, Delivery, StockMovement,
    FinanceTransaction, TeamMember, Task,
):
    admin.site.register(model)


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ("phone", "role", "user", "customer", "vendor")
    list_filter = ("role",)
    search_fields = ("phone", "user__first_name")
