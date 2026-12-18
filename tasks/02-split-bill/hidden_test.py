import itertools

import pytest

from ledger.split import split_bill


def test_example_from_issue():
    assert split_bill(100, 3) == [34, 33, 33]


def test_shares_always_add_up_and_differ_by_at_most_one_cent():
    for total, people in itertools.product(range(0, 251, 7), range(1, 9)):
        shares = split_bill(total, people)
        assert len(shares) == people
        assert sum(shares) == total
        assert max(shares) - min(shares) <= 1
        assert shares == sorted(shares, reverse=True)  # the extra cents go to the first people


def test_rounding_up_case():
    assert split_bill(200, 3) == [67, 67, 66]  # round(66.67) = 67 would add up to 201


def test_still_rejects_no_people():
    with pytest.raises(ValueError):
        split_bill(100, 0)
