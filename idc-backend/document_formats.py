"""File policy for transaction documents, independent of the storage backend."""

from dataclasses import dataclass
from email.parser import BytesHeaderParser
from typing import Callable

from werkzeug.utils import secure_filename


PO_CATEGORIES = {"client-po", "supplier-po"}
EMAIL_CATEGORIES = {"other", "rfq"}
DOCUMENT_CATEGORIES = PO_CATEGORIES | EMAIL_CATEGORIES | {"invoice"}
MAX_EMAIL_HEADER_BYTES = 64 * 1024


def _has_mail_headers(content: bytes) -> bool:
	# Saved email has no magic bytes. Inspect only the bounded header block.
	# Never interpret the body, follow links, or expand MIME attachments.
	prefix = content[:MAX_EMAIL_HEADER_BYTES].replace(b"\r\n", b"\n")
	headers, separator, _ = prefix.partition(b"\n\n")
	if not separator or any(byte < 32 and byte not in (9, 10) for byte in headers):
		return False
	message = BytesHeaderParser().parsebytes(headers)
	senders = message.get_all("From", [])
	return (
		not message.defects
		and len(senders) == 1
		and "@" in str(senders[0])
		and any(message.get(field) for field in ("Date", "To", "Subject", "Message-ID"))
	)


@dataclass(frozen=True)
class DocumentFormat:
	suffixes: tuple[str, ...]
	matches: Callable[[bytes], bool]
	categories: set[str]


FORMATS = {
	"application/pdf": DocumentFormat((".pdf",), lambda data: data.startswith(b"%PDF-"), DOCUMENT_CATEGORIES),
	"image/png": DocumentFormat((".png",), lambda data: data.startswith(b"\x89PNG\r\n\x1a\n"), DOCUMENT_CATEGORIES),
	"image/jpeg": DocumentFormat((".jpg", ".jpeg"), lambda data: data.startswith(b"\xff\xd8\xff"), DOCUMENT_CATEGORIES),
	"message/rfc822": DocumentFormat((".eml",), _has_mail_headers, EMAIL_CATEGORIES),
}


def upload_policy(max_bytes: int) -> dict:
	"""Describe the same rules the upload handler enforces to the file picker."""
	return {
		"max_bytes": max_bytes,
		"formats": [
			{"mime_type": mime, "suffixes": spec.suffixes, "categories": sorted(spec.categories)}
			for mime, spec in FORMATS.items()
		],
	}


def supports_document(category: str, name: str, mime_type: str) -> bool:
	format_ = FORMATS.get(mime_type)
	return bool(format_ and category in format_.categories and name.lower().endswith(format_.suffixes))


def download_filename(name: str, mime_type: str, document_id: int) -> str:
	"""Legacy records predate extension checks. Keep downloads on safe suffixes."""
	format_ = FORMATS.get(mime_type)
	safe_name = secure_filename(name)
	if format_ and safe_name.lower().endswith(format_.suffixes):
		return safe_name
	suffix = format_.suffixes[0] if format_ else ".bin"
	return f"document-{document_id}{suffix}"
