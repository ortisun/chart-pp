"""The desk records each handover once."""

from .store import find, save


class Parcel:
    status = None


def register(number):
    if find(number) is not None:
        raise ValueError("duplicate")
    parcel = Parcel()
    parcel.status = "accepted"
    save(number, parcel)
    return parcel


def lookup(number):
    parcel = find(number)
    if parcel is None:
        raise ValueError("unknown")
    return parcel


def deliver(number):
    parcel = lookup(number)
    if parcel.status != "accepted":
        raise ValueError("already_delivered")
    parcel.status = "delivered"
    return parcel
