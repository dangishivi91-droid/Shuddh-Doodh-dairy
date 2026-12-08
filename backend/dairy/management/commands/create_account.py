"""Create a login account from the command line.

Example (first owner account):
    python manage.py create_account --role owner --name "Dairy Owner" --phone 9876500000
The password is asked for interactively unless --password is given.
"""
import getpass

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from dairy.auth_views import normalise_phone
from dairy.models import UserProfile


class Command(BaseCommand):
    help = "Create a phone + password login with a role (owner, manager, accountant, collection, delivery)."

    def add_arguments(self, parser):
        parser.add_argument("--phone", required=True)
        parser.add_argument("--name", required=True)
        parser.add_argument(
            "--role", default="owner",
            choices=[r for r in UserProfile.Role.values if r not in ("customer", "vendor")],
        )
        parser.add_argument("--password")

    def handle(self, *args, **options):
        phone = normalise_phone(options["phone"])
        if len(phone) != 10:
            raise CommandError("Enter a valid 10-digit mobile number.")
        if User.objects.filter(username=phone).exists():
            raise CommandError("This mobile number already has an account.")
        password = options["password"] or getpass.getpass("Password: ")
        try:
            validate_password(password)
        except ValidationError as error:
            raise CommandError(" ".join(error.messages))
        role = options["role"]
        with transaction.atomic():
            user = User.objects.create_user(
                username=phone, password=password, first_name=options["name"][:150],
                is_staff=role == "owner", is_superuser=role == "owner",
            )
            UserProfile.objects.create(user=user, phone=phone, role=role)
        self.stdout.write(self.style.SUCCESS(f"Created {role} account for {phone}."))
