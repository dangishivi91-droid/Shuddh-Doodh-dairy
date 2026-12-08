"""Role-based API permissions.

Every staff ViewSet declares ``read_roles`` and ``write_roles``. Owners and
managers can do everything. Customers and vendors never reach the staff
ViewSets; they use the self-service ``/api/me/`` endpoint instead.
"""
from rest_framework.permissions import SAFE_METHODS, BasePermission

FULL_ACCESS_ROLES = {"owner", "manager"}
STAFF_ROLES = {"owner", "manager", "accountant", "collection", "delivery"}


def get_role(user):
    if not user or not getattr(user, "is_authenticated", False):
        return None
    # Clerk users are explicitly allow-listed by the dairy owner.
    if user.__class__.__name__ == "ClerkUser":
        return "owner"
    if getattr(user, "is_superuser", False):
        return "owner"
    profile = getattr(user, "profile", None)
    return profile.role if profile else None


class RolePermission(BasePermission):
    message = "Your role does not allow this action."

    def has_permission(self, request, view):
        role = get_role(request.user)
        if role is None:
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
