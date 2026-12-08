"""Private uploads: checked on the way in, only downloadable through authorised API views."""
import uuid
from pathlib import Path

from django.http import FileResponse, Http404
from rest_framework import serializers

MAX_BYTES = 5 * 1024 * 1024
SIGNATURES = {
    ".pdf": (b"%PDF-",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
}


def check_upload(upload):
    """Accept only small PDF/JPG/PNG files whose content matches the extension."""
    if upload is None:
        return None
    suffix = Path(upload.name).suffix.lower()
    if suffix not in SIGNATURES:
        raise serializers.ValidationError("Only PDF, JPG or PNG files are allowed.")
    if upload.size > MAX_BYTES:
        raise serializers.ValidationError("File is bigger than 5 MB.")
    head = upload.read(8)
    upload.seek(0)
    if not head.startswith(SIGNATURES[suffix]):
        raise serializers.ValidationError("The file content does not match its type.")
    upload.name = f"{uuid.uuid4().hex}{suffix}"  # never keep a user-chosen path or name
    return upload


def download(field, filename):
    if not field:
        raise Http404
    suffix = Path(field.name).suffix
    try:
        handle = field.open("rb")
    except FileNotFoundError:
        raise Http404
    response = FileResponse(handle, as_attachment=True, filename=f"{filename}{suffix}")
    response["X-Content-Type-Options"] = "nosniff"
    return response
