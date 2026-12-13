"""Verify content-addressed samples before publishing atomic cache entries."""

from hashlib import sha1
from http.client import HTTPException
import os
from pathlib import Path
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.request import urlopen

_TIMEOUT = 30
_ATTEMPTS = 3


def cache_dir(library: str, revision: str) -> Path:
    base = Path(os.environ.get("XDG_CACHE_HOME", ""))
    if not base.is_absolute():
        base = Path.home() / ".cache"
    return base / "cadenza" / library / revision


def _matches_blob(path: Path, expected_sha1: str) -> bool:
    try:
        source = path.open("rb")
    except FileNotFoundError:
        return False
    with source:
        size = os.fstat(source.fileno()).st_size
        digest = sha1(f"blob {size}\0".encode("ascii"))
        while chunk := source.read(128 * 1024):
            digest.update(chunk)
    return digest.hexdigest() == expected_sha1


def ensure_blob(path: Path, expected_sha1: str, url: str) -> Path:
    if _matches_blob(path, expected_sha1):
        return path

    path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(_ATTEMPTS):
        pending = None
        try:
            with urlopen(url, timeout=_TIMEOUT) as response:
                with NamedTemporaryFile(dir=path.parent, delete=False) as target:
                    pending = Path(target.name)
                    copyfileobj(response, target)
            if not _matches_blob(pending, expected_sha1):
                raise OSError("Git blob checksum mismatch")
            pending.replace(path)
            return path
        except (OSError, HTTPException) as error:
            if attempt == _ATTEMPTS - 1:
                raise RuntimeError(f"Unable to cache {path.name}: {error}") from error
        finally:
            if pending is not None:
                pending.unlink(missing_ok=True)
        sleep(2**attempt)

    raise AssertionError("Download attempts exhausted")
