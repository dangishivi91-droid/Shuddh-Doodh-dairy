"""CSV import of customers/vendors with a preview, and private documents for each of them."""
import csv
import io
import re

from django.db import transaction
from rest_framework import serializers, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response

from . import billing, files
from .models import Customer, PartyDocument, Vendor
from .permissions import RolePermission
from .tenancy import TenantModelSerializer, TenantViewSetMixin, request_dairy

MAX_ROWS = 1000
MAX_CSV_BYTES = 1024 * 1024
COLUMNS = {
    "customers": (Customer, ["name", "phone", "whatsapp", "email", "address", "area", "route",
                             "customer_type", "delivery_instructions", "opening_balance", "joined_on"]),
    "vendors": (Vendor, ["name", "phone", "whatsapp", "village", "address", "category", "milk_type",
                         "payment_cycle", "opening_balance", "joined_on"]),
}


def _phone_key(value):
    return re.sub(r"\D", "", value or "")[-10:]


def _name_key(value):
    return " ".join((value or "").split()).casefold()


def _row_serializer(model, columns):
    meta = type("Meta", (), {"model": model, "fields": columns})
    return type("ImportRowSerializer", (TenantModelSerializer,), {"Meta": meta})


def _read(upload):
    if upload is None:
        raise serializers.ValidationError({"file": "Choose a CSV file."})
    if upload.size > MAX_CSV_BYTES:
        raise serializers.ValidationError({"file": "File is bigger than 1 MB."})
    try:
        text = upload.read().decode("utf-8-sig")
    except UnicodeDecodeError:
        raise serializers.ValidationError({"file": "Save the sheet as CSV UTF-8 and try again."})
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows:
        raise serializers.ValidationError({"file": "The file has no rows."})
    if len(rows) > MAX_ROWS:
        raise serializers.ValidationError({"file": f"Import at most {MAX_ROWS} rows at a time."})
    return rows


def check_rows(request, kind, rows):
    """Mark every row new / duplicate / error. Nothing is saved here."""
    model, columns = COLUMNS[kind]
    serializer_class = _row_serializer(model, columns)
    existing = model.objects.filter(dairy=request_dairy(request)).values_list("name", "phone")
    names = {_name_key(name) for name, phone in existing if not _phone_key(phone)}
    all_names = {_name_key(name) for name, _ in existing}
    phones = {_phone_key(phone) for _, phone in existing} - {""}

    results = []
    for number, raw in enumerate(rows, start=2):  # row 1 is the header
        data = {}
        for key, value in raw.items():
            key = (key or "").strip().lower().replace(" ", "_")
            if key in columns and (value or "").strip():
                data[key] = value.strip()
        name, phone = data.get("name", ""), _phone_key(data.get("phone"))
        result = {"row": number, "name": name, "phone": data.get("phone", ""), "status": "new", "message": ""}
        serializer = serializer_class(data=data, context={"request": request})
        if not serializer.is_valid():
            result["status"] = "error"
            result["message"] = "; ".join(f"{k}: {' '.join(map(str, v))}" for k, v in serializer.errors.items())
        elif (phone and phone in phones) or (not phone and _name_key(name) in all_names) or \
                (phone and _name_key(name) in names):
            result["status"] = "duplicate"
            result["message"] = "Same phone or name already exists."
        else:
            result["serializer"] = serializer
            all_names.add(_name_key(name))
            if phone:
                phones.add(phone)
            else:
                names.add(_name_key(name))
        results.append(result)
    return results


@api_view(["GET", "POST"])
@permission_classes([RolePermission])
def import_csv(request, kind):
    if kind not in COLUMNS:
        return Response({"error": "Unknown import."}, status=404)
    if request.method == "GET":
        return Response({"columns": COLUMNS[kind][1]})
    commit = str(request.data.get("commit", "")).lower() in {"1", "true", "yes"}
    results = check_rows(request, kind, _read(request.FILES.get("file")))
    created = 0
    with transaction.atomic():
        for result in results:
            serializer = result.pop("serializer", None)
            if commit and serializer:
                record = serializer.save(dairy=request_dairy(request))
                created += 1
                billing.audit(request.user, "record_imported", record, row=result["row"])
    counts = {status: sum(r["status"] == status for r in results) for status in ("new", "duplicate", "error")}
    return Response({"rows": results, "counts": counts, "created": created})


import_csv.cls.read_roles = set()
import_csv.cls.write_roles = set()


class PartyDocumentSerializer(TenantModelSerializer):
    uploaded_by_name = serializers.CharField(source="uploaded_by.username", read_only=True, default="")
    file = serializers.FileField(write_only=True)

    class Meta:
        model = PartyDocument
        fields = ["id", "customer", "vendor", "title", "file", "uploaded_by_name", "created_at"]

    def validate_file(self, upload):
        return files.check_upload(upload)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if bool(attrs.get("customer")) == bool(attrs.get("vendor")):
            raise serializers.ValidationError("Link the document to one customer or one vendor.")
        return attrs


class PartyDocumentViewSet(TenantViewSetMixin, viewsets.ModelViewSet):
    """ID proofs, agreements and the like. Only owner, manager and accountant can see them."""

    permission_classes = [RolePermission]
    read_roles = {"accountant"}
    write_roles = set()
    queryset = PartyDocument.objects.select_related("uploaded_by").order_by("-created_at")
    serializer_class = PartyDocumentSerializer
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        queryset = super().get_queryset()
        for key in ("customer", "vendor"):
            value = self.request.query_params.get(key)
            if value and value.isdigit():
                queryset = queryset.filter(**{key: value})
        return queryset

    def perform_create(self, serializer):
        document = serializer.save(dairy=request_dairy(self.request), uploaded_by=self.request.user)
        billing.audit(self.request.user, "document_added", document, title=document.title)

    def perform_destroy(self, instance):
        billing.audit(self.request.user, "document_removed", instance, title=instance.title)
        instance.file.delete(save=False)
        instance.delete()

    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        document = self.get_object()
        return files.download(document.file, f"document-{document.pk}")
