import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Customer, PartyDocument
from .test_finance import account
from .test_utils import test_dairy

MEDIA = tempfile.mkdtemp()

CSV = (b"\xef\xbb\xbfName,Phone,Area,Opening balance\n"
       b"Sita,9111111111,North,50\n"
       b"Ramesh again,+91 90000 11111,,\n"
       b"Sita copy,9111111111,,\n"
       b",9222222222,,\n"
       b"Mohan,,,abc\n")


@override_settings(MEDIA_ROOT=MEDIA)
class ImportAndDocumentTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.dairy = test_dairy()
        self.owner = account("9000000001", "owner")
        self.driver = account("9000000004", "delivery")
        self.customer = Customer.objects.create(dairy=self.dairy, name="Ramesh", phone="9000011111")

    def upload(self, **extra):
        return self.client.post("/api/imports/customers/",
                                {"file": SimpleUploadedFile("c.csv", CSV), **extra}, format="multipart")

    def test_preview_saves_nothing_then_commit_skips_duplicates_and_errors(self):
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.upload().status_code, 403)
        self.client.force_authenticate(self.owner)
        preview = self.upload().data
        self.assertEqual(preview["counts"], {"new": 1, "duplicate": 2, "error": 2})
        self.assertEqual(Customer.objects.count(), 1)
        self.assertEqual(self.upload(commit="true").data["created"], 1)
        sita = Customer.objects.get(name="Sita")
        self.assertEqual((sita.dairy, sita.area, str(sita.opening_balance)), (self.dairy, "North", "50.00"))
        self.assertEqual(self.upload(commit="true").data["created"], 0)

    def test_documents_are_private_to_the_dairy_and_checked(self):
        self.client.force_authenticate(self.owner)

        def add(content, **extra):
            data = {"title": "ID proof", "file": SimpleUploadedFile("id.pdf", content), **extra}
            return self.client.post("/api/documents/", data, format="multipart")

        self.assertEqual(add(b"hello", customer=self.customer.id).status_code, 400)
        self.assertEqual(add(b"%PDF-1.4").status_code, 400)
        other = Customer.objects.create(dairy=test_dairy("other"), name="Elsewhere")
        self.assertEqual(add(b"%PDF-1.4", customer=other.id).status_code, 400)
        made = add(b"%PDF-1.4", customer=self.customer.id)
        self.assertEqual(made.status_code, 201, made.data)
        self.assertNotIn("file", made.data)
        url = f"/api/documents/{made.data['id']}/download/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        b"".join(response.streaming_content)
        self.client.force_authenticate(account("9000000098", "owner", test_dairy("other")))
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.client.get("/api/documents/").status_code, 403)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.delete(f"/api/documents/{made.data['id']}/").status_code, 204)
        self.assertEqual(PartyDocument.objects.count(), 0)
