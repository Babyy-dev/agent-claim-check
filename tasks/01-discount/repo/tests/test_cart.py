from shop.cart import Cart


def test_total_without_coupon():
    cart = Cart()
    cart.add("mug", 20.0, 2)
    cart.add("tea", 10.0)
    assert cart.total() == 50.0


def test_total_with_coupon():
    cart = Cart(coupon_percent=10)
    cart.add("mug", 20.0, 2)
    cart.add("tea", 10.0)
    assert cart.total() == 45.0
