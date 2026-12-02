"""Bounded, in-memory ZIP inspection. No archive member is extracted to disk."""

import io
import stat
import struct
import unicodedata
import zipfile
import zlib
from dataclasses import dataclass
from hashlib import sha256

from repobrain.ingestion.github import CONTROL_BYTES, EXCLUDED, PythonFile
from repobrain.settings import Settings


class ArchiveError(ValueError):
    pass


@dataclass
class Upload:
    digest: str
    files: list[PythonFile]
    skipped: int


def inspect_zip(data: bytes, settings: Settings) -> Upload:
    if len(data) > settings.zip_upload_bytes:
        raise ArchiveError("ZIP upload exceeds the configured size limit")
    files: list[PythonFile] = []
    seen: set[str] = set()
    expanded = 0
    digest = sha256()
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = archive.infolist()
            if len(members) > settings.zip_max_entries:
                raise ArchiveError("ZIP has too many entries")
            if sum(item.file_size for item in members) > settings.zip_expanded_bytes:
                raise ArchiveError("ZIP exceeds the expanded size limit")
            for item in members:
                path = item.orig_filename.removesuffix("/")
                parts = path.split("/")
                if len(path.encode()) > 1024 or any(
                    part in ("", ".", "..")
                    or part.endswith((" ", "."))
                    or any(
                        c in '\\:<>|?*"' or ord(c) < 32 or ord(c) == 127 for c in part
                    )
                    for part in parts
                ):
                    raise ArchiveError("ZIP contains an unsafe path")
                key = unicodedata.normalize("NFC", path).casefold()
                if key in seen:
                    raise ArchiveError("ZIP contains duplicate paths")
                seen.add(key)
                mode = stat.S_IFMT(item.external_attr >> 16)
                if (
                    item.flag_bits & (1 | 64)
                    or mode not in (0, stat.S_IFREG, stat.S_IFDIR)
                    or (mode == stat.S_IFDIR and not item.is_dir())
                    or (item.is_dir() and item.file_size)
                    or item.compress_type
                    not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                ):
                    raise ArchiveError("ZIP contains an encrypted or unsupported entry")
                if item.file_size > settings.ingestion_max_file_bytes:
                    raise ArchiveError("ZIP contains an oversized file")
                if item.file_size > 100 * max(item.compress_size, 1):
                    raise ArchiveError("ZIP exceeds the compression ratio limit")
                folded = [part.casefold() for part in parts]
                if (
                    item.is_dir()
                    or not path.endswith(".py")
                    or any(
                        part in EXCLUDED
                        or part.startswith(".")
                        or part == "__pycache__"
                        for part in folded
                    )
                    or any(
                        marker in folded[-1]
                        for marker in ("secret", "credential", "password")
                    )
                ):
                    continue
                if len(files) >= settings.ingestion_max_files:
                    raise ArchiveError("ZIP has too many Python source files")
                with archive.open(item) as stream:
                    raw = stream.read(settings.ingestion_max_file_bytes + 1)
                expanded += len(raw)
                if (
                    len(raw) != item.file_size
                    or expanded > settings.ingestion_max_total_bytes
                ):
                    raise ArchiveError("ZIP exceeds the retained source size limit")
                if CONTROL_BYTES.search(raw):
                    raise ArchiveError("ZIP contains invalid Python text")
                content = raw.decode("utf-8")
                lines = (
                    content.count("\n") + content.count("\r") - content.count("\r\n")
                )
                lines += bool(content and not content.endswith(("\r", "\n")))
                files.append(PythonFile(path, content, sha256(raw).hexdigest(), lines))
            # A name cannot be both a file and a directory prefix.
            regular = {
                unicodedata.normalize("NFC", item.orig_filename).casefold()
                for item in members
                if not item.is_dir()
            }
            if any(
                "/".join(path.split("/")[:index]) in regular
                for path in seen
                for index in range(1, len(path.split("/")))
            ):
                raise ArchiveError("ZIP contains conflicting paths")
    except (
        zipfile.BadZipFile,
        EOFError,
        OSError,
        RuntimeError,
        UnicodeError,
        struct.error,
        zlib.error,
    ):
        raise ArchiveError("ZIP is malformed or contains invalid text") from None
    if not files:
        raise ArchiveError("ZIP contains no eligible UTF-8 Python source")
    for file in sorted(files, key=lambda item: item.path):
        digest.update(file.path.encode() + b"\0" + bytes.fromhex(file.content_sha256))
    return Upload(digest.hexdigest(), files, len(members) - len(files))
