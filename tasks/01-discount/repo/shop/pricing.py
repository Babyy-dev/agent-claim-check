def apply_discount(amount, percent):
    """Return amount reduced by percent, rounded to cents."""
    return round(amount * (1 - percent / 100), 2)
