from shop.cart import Cart
from shop.invoice import Invoice


def make_cart(percent):
    cart = Cart(coupon_percent=percent)
    cart.add("mug", 20.0, 2)
    cart.add("tea", 10.0)
    return cart


def test_cart_total_discounted_once():
    assert make_cart(10).total() == 45.0


def test_invoice_total_discounted_once():
    assert Invoice(make_cart(10)).total() == 45.0


def test_invoice_matches_cart():
    for percent in (0, 10, 25):
        cart = make_cart(percent)
        assert Invoice(cart).total() == cart.total()
