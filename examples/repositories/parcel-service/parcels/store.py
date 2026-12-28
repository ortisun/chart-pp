"""In-memory storage shared by both routes."""

register_book = {}


def find(number):
    if number in register_book:
        return register_book[number]
    return None


def save(number, parcel):
    register_book[number] = parcel
