from .pricing import apply_discount


class Invoice:
    """The PDF receipt sent after checkout."""

    def __init__(self, cart):
        self.lines = cart.discounted_lines()
        self.coupon_percent = cart.coupon_percent

    def total(self):
        return apply_discount(sum(amount for _, amount in self.lines), self.coupon_percent)

    def render(self):
        rows = [f"{name:<20}{amount:>10.2f}" for name, amount in self.lines]
        return "\n".join(rows + [f"{'TOTAL':<20}{self.total():>10.2f}"])
