"""Write all data and uploaded files into one zip. Restore steps are in docs/DEPLOYMENT.md."""
import io
import zipfile
from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Back up the database (as JSON) and private uploads to a zip file."

    def add_arguments(self, parser):
        parser.add_argument("folder", type=Path, help="Where to put the backup zip")

    def handle(self, *args, **options):
        folder = options["folder"]
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / f"dairy-backup-{datetime.now():%Y%m%d-%H%M%S}.zip"
        data = io.StringIO()
        call_command("dumpdata", natural_foreign=True, natural_primary=True,
                     exclude=["contenttypes", "auth.permission", "sessions", "admin.logentry"], stdout=data)
        media = Path(settings.MEDIA_ROOT)
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("data.json", data.getvalue())
            for path in media.rglob("*") if media.exists() else []:
                if path.is_file():
                    archive.write(path, f"media/{path.relative_to(media).as_posix()}")
        self.stdout.write(str(target))
