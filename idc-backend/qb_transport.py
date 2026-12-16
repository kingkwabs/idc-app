"""Bounded HTTP transports for both Intuit OAuth and QuickBooks API requests."""

import math
import os

from intuitlib.client import AuthClient
from quickbooks import QuickBooks
from requests.adapters import HTTPAdapter


# Match the existing default of the pinned python-quickbooks client.
QB_MINOR_VERSION = 75


def quickbooks_http_timeout() -> tuple[float, float]:
	values = []
	for name, default, maximum in (
		("QB_HTTP_CONNECT_TIMEOUT_SECONDS", "3", 30),
		("QB_HTTP_READ_TIMEOUT_SECONDS", "15", 60),
	):
		value = float(os.getenv(name, default))
		if not math.isfinite(value) or value <= 0 or value > maximum:
			raise ValueError(f"{name} must be greater than zero and at most {maximum}")
		values.append(value)
	return values[0], values[1]


class TimeoutAuthClient(AuthClient):
	"""The SDK performs discovery in __init__, so bound requests before it runs."""

	def __init__(self, *args, **kwargs):
		self.request_timeout = quickbooks_http_timeout()
		super().__init__(*args, **kwargs)

	def request(self, method, url, **kwargs):
		if kwargs.get("timeout") is None:
			kwargs["timeout"] = self.request_timeout
		return super().request(method, url, **kwargs)


class TimeoutHTTPAdapter(HTTPAdapter):
	def __init__(self, timeout: tuple[float, float]):
		self.request_timeout = timeout
		super().__init__()

	def send(self, request, **kwargs):
		if kwargs.get("timeout") is None:
			kwargs["timeout"] = self.request_timeout
		return super().send(request, **kwargs)


class TimeoutQuickBooks(QuickBooks):
	"""Apply the same boundary to the OAuth2 session created by the API SDK."""

	def _start_session(self):
		refresh_token = super()._start_session()
		self.session.mount("https://", TimeoutHTTPAdapter(quickbooks_http_timeout()))
		return refresh_token
