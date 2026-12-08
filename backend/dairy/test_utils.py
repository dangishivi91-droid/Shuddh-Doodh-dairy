from .models import Dairy


def test_dairy(slug="test-dairy"):
    dairy, _ = Dairy.objects.get_or_create(slug=slug, defaults={"name": slug.replace("-", " ").title()})
    return dairy


test_dairy.__test__ = False  # not a test case
