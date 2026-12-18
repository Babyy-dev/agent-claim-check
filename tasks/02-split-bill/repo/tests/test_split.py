import pytest

from ledger.split import split_bill


def test_even_split():
    assert split_bill(90, 3) == [30, 30, 30]


def test_needs_at_least_one_person():
    with pytest.raises(ValueError):
        split_bill(100, 0)
