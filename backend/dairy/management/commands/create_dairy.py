"""Create a new dairy (tenant).

    python manage.py create_dairy --name "Gokul Dairy" --slug gokul
Then add its owner with create_account --role owner --dairy gokul.
"""
from django.core.management.base import BaseCommand, CommandError
from django.utils.text import slugify

from dairy.models import Dairy


class Command(BaseCommand):
    help = "Create a dairy (tenant)."

    def add_arguments(self, parser):
        parser.add_argument("--name", required=True)
        parser.add_argument("--slug")
        parser.add_argument("--plan", default="trial", choices=Dairy.Plan.values)

    def handle(self, *args, **options):
        slug = slugify(options["slug"] or options["name"])[:60]
        if Dairy.objects.filter(slug=slug).exists():
            raise CommandError(f"A dairy with slug '{slug}' already exists.")
        Dairy.objects.create(name=options["name"], slug=slug, plan=options["plan"])
        self.stdout.write(self.style.SUCCESS(f"Created dairy '{options['name']}' (slug: {slug})."))
