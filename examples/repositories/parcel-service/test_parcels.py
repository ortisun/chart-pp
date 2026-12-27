"""Exercise the routes and their failure cases."""
from unittest import TestCase
from parcels.api import create_parcel, deliver_parcel, router
from parcels.store import register_book


class Handover(TestCase):
    def setUp(self):
        register_book.clear()

    def test_handover(self):
        self.assertIs(router.routes["POST", "/parcels"], create_parcel)
        self.assertIs(router.routes["POST", "/deliver"], deliver_parcel)
        self.assertEqual(create_parcel(1).status, "accepted")
        self.assertEqual(deliver_parcel(1).status, "delivered")
        with self.assertRaises(ValueError):
            deliver_parcel(1)

    def test_unknown(self):
        with self.assertRaises(ValueError):
            deliver_parcel(2)

    def test_duplicate(self):
        create_parcel(3)
        with self.assertRaises(ValueError):
            create_parcel(3)
