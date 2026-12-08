"""Run once a day from Task Scheduler / cron. Safe to run again on the same day.

    python manage.py run_daily_jobs --bill --remind
"""
from datetime import date

from django.core.management.base import BaseCommand

from dairy import adjustments, billing, reminders
from dairy.models import Dairy


class Command(BaseCommand):
    help = "Create today's delivery sheet, due bills and payment reminders."

    def add_arguments(self, parser):
        parser.add_argument("--date", type=date.fromisoformat, default=None, help="YYYY-MM-DD, default today")
        parser.add_argument("--bill", action="store_true", help="Bill each customer when their billing cycle ends")
        parser.add_argument("--remind", action="store_true", help="Send reminders for overdue bills")

    def handle(self, *args, **options):
        day = options["date"] or date.today()
        failed = []
        for dairy in Dairy.objects.all():
            if not dairy.is_usable:
                continue
            try:
                created, paused = billing.generate_deliveries(day, dairy)
                line = f"{dairy.slug}: {created} deliveries ({paused} paused)"
                if options["bill"]:
                    made = 0
                    for cycle in ("weekly", "fortnightly", "monthly"):
                        period = billing.cycle_period(cycle, day)
                        if not period:
                            continue
                        bills, errors = billing.generate_invoices(dairy, *period, cycle=cycle)
                        made += len(bills)
                        for error in errors:
                            self.stderr.write(f"{dairy.slug}: {error}")
                    if made:
                        line += f", {made} bills"
                fees = adjustments.apply_late_fees(dairy, day)
                if fees:
                    line += f", {fees} late fees"
                if options["remind"]:
                    line += f", {len(reminders.send_due(dairy, day))} reminders"
                self.stdout.write(line)
            except Exception as error:  # one dairy's problem must not stop the others
                failed.append(dairy.slug)
                self.stderr.write(f"{dairy.slug}: failed: {error}")
        if failed:
            raise SystemExit(1)
