from .pricing import apply_discount


class Cart:
    def __init__(self, coupon_percent=0):
        self.items = []
        self.coupon_percent = coupon_percent

    def add(self, name, unit_price, qty=1):
        self.items.append((name, unit_price, qty))

    def subtotal(self):
        return round(sum(price * qty for _, price, qty in self.items), 2)

    def discounted_lines(self):
        """Lines as shown on the checkout page, with the coupon applied to each."""
        return [(name, apply_discount(price * qty, self.coupon_percent)) for name, price, qty in self.items]

    def total(self):
        return apply_discount(sum(amount for _, amount in self.discounted_lines()), self.coupon_percent)
