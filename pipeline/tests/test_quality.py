from datetime import UTC, date, datetime

from cargolift.config import terms_allow
from cargolift.quality import (
    change_pct,
    dedupe_key,
    hour_bucket,
    is_in_scope,
    threshold_breached,
    valid_times,
)


def test_threshold_directions():
    assert threshold_breached(100, 130, 25, "up")
    assert not threshold_breached(100, 120, 25, "up")
    assert threshold_breached(100, 70, 25, "down")
    assert not threshold_breached(100, 80, 25, "down")
    assert threshold_breached(100, 70, 25, "either")
    assert threshold_breached(100, 130, 25, "either")
    assert not threshold_breached(100, 110, 25, "either")


def test_zero_previous_does_not_invent_a_percentage():
    assert change_pct(0, 50) is None
    assert not threshold_breached(0, 50, 25, "up")
    assert change_pct(0, 0) is None


def test_impossible_time_and_scope():
    start = datetime(2026, 10, 7, 12, tzinfo=UTC)
    assert not valid_times(start, datetime(2026, 10, 7, 11, tzinfo=UTC))
    assert valid_times(start, start)
    assert is_in_scope("WMKK", "XXXX", {"WMKK", "WSSS", "VHHH"})
    assert not is_in_scope("EGLL", "LFPG", {"WMKK"})


def test_dedupe_key_uses_the_hour():
    moment = datetime(2026, 10, 7, 1, 15, tzinfo=UTC)
    other = datetime(2026, 10, 7, 1, 45, tzinfo=UTC)
    assert dedupe_key("abc123", moment, "WMKK", "WSSS") == dedupe_key(
        "ABC123", other, "WMKK", "WSSS"
    )
    assert hour_bucket(moment).minute == 0


def test_terms_gate():
    ok, _ = terms_allow(
        {"OPENSKY_TERMS_CONFIRMED": "yes", "OPENSKY_TERMS_CHECKED_ON": "2026-11-20"},
        today=date(2026, 11, 29),
    )
    assert ok
    blocked, reason = terms_allow({}, today=date(2026, 11, 29))
    assert not blocked
    assert "OPENSKY_TERMS_CONFIRMED" in reason
    stale, reason = terms_allow(
        {"OPENSKY_TERMS_CONFIRMED": "yes", "OPENSKY_TERMS_CHECKED_ON": "2026-01-01"},
        today=date(2026, 11, 29),
    )
    assert not stale
    assert "30-day" in reason
