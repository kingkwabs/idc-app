"""Shared, atomic abuse limits using the existing database, without raw identities."""

import hashlib
import ipaddress
import json
import math
import os
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from flask import request
from sqlalchemy import case, delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from database import db_session
from models import RateLimitBucket


@dataclass(frozen=True)
class RateLimitDecision:
	allowed: bool
	retry_after: int


def _now() -> datetime:
	return datetime.now(timezone.utc).replace(tzinfo=None)


def _prune_expired_buckets(now: datetime) -> None:
	"""Release cleanup locks before a counter transaction takes its target lock."""
	with db_session() as session:
		statement = (
			select(RateLimitBucket.key_hash)
			.where(RateLimitBucket.expires_at <= now)
			.order_by(RateLimitBucket.expires_at, RateLimitBucket.key_hash)
			.limit(1000)
		)
		if session.get_bind().dialect.name == "postgresql":
			statement = statement.with_for_update(skip_locked=True)
		keys = session.scalars(statement).all()
		if keys:
			session.execute(delete(RateLimitBucket).where(
				RateLimitBucket.key_hash.in_(keys), RateLimitBucket.expires_at <= now,
			))


def consume_rate_limit(namespace: str, identity: str, limit: int, window_seconds: int) -> RateLimitDecision:
	"""Commit an atomic attempt independently of whether the caller later succeeds."""
	if limit < 1 or window_seconds < 1:
		raise ValueError("Rate limits and windows must be positive")
	now = _now()
	key_hash = hashlib.sha256(json.dumps([namespace, identity]).encode("utf-8")).hexdigest()
	_prune_expired_buckets(now)
	with db_session() as session:
		dialect = session.get_bind().dialect.name
		if dialect not in {"postgresql", "sqlite"}:
			raise RuntimeError("Shared rate limits require PostgreSQL or SQLite")
		insert = pg_insert if dialect == "postgresql" else sqlite_insert
		expires_at = now + timedelta(seconds=window_seconds)
		statement = insert(RateLimitBucket).values(key_hash=key_hash, attempts=1, expires_at=expires_at)
		statement = statement.on_conflict_do_update(
			index_elements=[RateLimitBucket.key_hash],
			set_={
				"attempts": case(
					(RateLimitBucket.expires_at <= now, 1),
					(RateLimitBucket.attempts <= limit, RateLimitBucket.attempts + 1),
					else_=RateLimitBucket.attempts,
				),
				"expires_at": case((RateLimitBucket.expires_at <= now, expires_at), else_=RateLimitBucket.expires_at),
			},
		).returning(RateLimitBucket.attempts, RateLimitBucket.expires_at)
		attempts, expiry = session.execute(statement).one()
		return RateLimitDecision(
			allowed=attempts <= limit,
			retry_after=max(1, math.ceil((expiry - now).total_seconds())) if attempts > limit else 0,
		)


def trusted_proxy_networks():
	"""Only an explicitly trusted network peer may supply forwarded client addresses."""
	return tuple(
		ipaddress.ip_network(value.strip(), strict=False)
		for value in os.getenv("TRUSTED_PROXY_CIDRS", "").split(",") if value.strip()
	)


def request_client_ip() -> str:
	try:
		peer = ipaddress.ip_address(request.remote_addr or "")
	except ValueError:
		return "unknown"
	networks = trusted_proxy_networks()
	def trusted(address):
		return any(address in network for network in networks)
	if not trusted(peer):
		return str(peer)
	forwarded = request.headers.get("X-Forwarded-For", "").split(",")
	if len(forwarded) > 20:
		return str(peer)
	# Walk from the connected peer toward the client and stop at the first untrusted hop.
	for raw_address in reversed(forwarded):
		try:
			address = ipaddress.ip_address(raw_address.strip())
		except ValueError:
			return str(peer)
		if not trusted(address):
			return str(address)
	return str(peer)
