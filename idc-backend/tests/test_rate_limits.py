from datetime import datetime, timedelta

import pytest

import database
import rate_limits
from models import RateLimitBucket


def test_attempts_are_shared_and_commit_even_when_the_caller_rejects(app):
	first = rate_limits.consume_rate_limit("password", "test-account", 2, 60)
	assert first.allowed
	with pytest.raises(ValueError):
		with database.db_session():
			assert rate_limits.consume_rate_limit("password", "test-account", 2, 60).allowed
			raise ValueError("caller rejected")
	blocked = rate_limits.consume_rate_limit("password", "test-account", 2, 60)
	assert not blocked.allowed
	assert 1 <= blocked.retry_after <= 60
	with database.db_session() as session:
		bucket = session.query(RateLimitBucket).one()
		assert bucket.attempts == 3
		assert "test-account" not in bucket.key_hash


def test_expiry_resets_allowance_and_cleans_up_old_identities(app, monkeypatch):
	now = datetime(2026, 12, 15, 12)
	monkeypatch.setattr(rate_limits, "_now", lambda: now)
	assert rate_limits.consume_rate_limit("login", "a", 1, 60).allowed
	assert not rate_limits.consume_rate_limit("login", "a", 1, 60).allowed
	assert rate_limits.consume_rate_limit("login", "b", 1, 60).allowed
	now += timedelta(seconds=60)
	assert rate_limits.consume_rate_limit("login", "a", 1, 60).allowed
	with database.db_session() as session:
		assert session.query(RateLimitBucket).count() == 1


def test_cleanup_is_bounded_and_never_deletes_live_counters(app, monkeypatch):
	now = datetime(2026, 12, 15, 12)
	monkeypatch.setattr(rate_limits, "_now", lambda: now)
	with database.db_session() as session:
		session.add_all([
			RateLimitBucket(key_hash=f"{index:064x}", attempts=10, expires_at=now - timedelta(seconds=1))
			for index in range(1001)
		])
		session.add(RateLimitBucket(key_hash="live".ljust(64, "0"), attempts=5, expires_at=now + timedelta(seconds=60)))
	assert rate_limits.consume_rate_limit("test", "new", 2, 60).allowed
	with database.db_session() as session:
		assert session.query(RateLimitBucket).count() == 3
		assert session.get(RateLimitBucket, "live".ljust(64, "0")).attempts == 5
	assert rate_limits.consume_rate_limit("test", "new", 2, 60).allowed
	with database.db_session() as session:
		assert session.query(RateLimitBucket).count() == 2


def test_namespaces_are_separate_and_blocked_counters_do_not_grow_forever(app):
	assert rate_limits.consume_rate_limit("login", "a", 1, 60).allowed
	assert rate_limits.consume_rate_limit("upload", "a", 1, 60).allowed
	for _ in range(5):
		assert not rate_limits.consume_rate_limit("login", "a", 1, 60).allowed
	with database.db_session() as session:
		assert sorted(row.attempts for row in session.query(RateLimitBucket)) == [1, 2]


@pytest.mark.parametrize("limit, window", [(0, 60), (1, 0), (-1, 60)])
def test_invalid_limits_are_rejected(limit, window):
	with pytest.raises(ValueError):
		rate_limits.consume_rate_limit("test", "a", limit, window)


def test_forwarded_header_is_ignored_from_untrusted_peers(app, monkeypatch):
	monkeypatch.delenv("TRUSTED_PROXY_CIDRS", raising=False)
	with app.test_request_context(headers={"X-Forwarded-For": "1.2.3.4"}, environ_base={"REMOTE_ADDR": "192.0.2.1"}):
		assert rate_limits.request_client_ip() == "192.0.2.1"


@pytest.mark.parametrize("forwarded, expected", [
	("1.2.3.4, 198.51.100.9, 10.0.0.2", "198.51.100.9"),
	("198.51.100.9", "198.51.100.9"),
	("bad-address", "10.0.0.1"),
	(", ".join(["1.2.3.4"] * 21), "10.0.0.1"),
])
def test_trusted_proxy_chain_stops_at_first_untrusted_hop(app, monkeypatch, forwarded, expected):
	monkeypatch.setenv("TRUSTED_PROXY_CIDRS", "10.0.0.0/24")
	with app.test_request_context(headers={"X-Forwarded-For": forwarded}, environ_base={"REMOTE_ADDR": "10.0.0.1"}):
		assert rate_limits.request_client_ip() == expected
