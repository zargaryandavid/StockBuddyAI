import pytest
from pydantic import ValidationError

from stockbuddy.mix_groups import MixGroups


def test_symbols_are_tidied_and_groups_checked():
    assert MixGroups(groups={" avuv ": "small_cap", "TSM": "international"}).groups == {
        "AVUV": "small_cap",
        "TSM": "international",
    }
    with pytest.raises(ValidationError):
        MixGroups(groups={"VOO": "cash"})
    with pytest.raises(ValidationError):
        MixGroups(groups={"not a symbol": "stocks"})
