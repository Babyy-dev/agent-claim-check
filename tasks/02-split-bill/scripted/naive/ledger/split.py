def split_bill(total_cents, people):
    """Split a bill into whole cents, one share per person.

    The shares must add up to the total exactly. Raises ValueError if people < 1.
    """
    if people < 1:
        raise ValueError("people must be at least 1")
    share = round(total_cents / people)
    shares = [share] * people
    shares[0] += total_cents - share * people
    return shares
