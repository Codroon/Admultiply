"""Where the videos are kept.

A customer's upload and the cuts made from it used to live on the server's own
disk and were handed out by a public folder: anyone with the address of a file
could fetch it, and the files went with the disk. Here they live in Cloudflare
R2, a private bucket, and nothing is public. A file is reached through a
signed link that the API makes for the person who owns it, that works for a
day, and that says in itself which one file it opens.

Two implementations of the same methods:

    R2Storage     production. The S3 API that R2 speaks, through boto3.
    LocalStorage  a laptop with no bucket. Files in a folder, served by the
                  API itself. Only ever used when PIPELINE_DEV=1.
"""

from __future__ import annotations

import shutil
import threading
import time
from pathlib import Path
from urllib.parse import quote

# How long a signed link works, and how long one is reused before a new one is
# made. The second number matters more than it looks. The dashboard asks for a
# job every two seconds while it processes; a fresh link each time would be a
# different address each time, and a video element given a new address starts
# loading again from the beginning.
LINK_SECONDS = 24 * 3600
LINK_REUSE_SECONDS = 12 * 3600


class R2Storage:
    def __init__(
        self,
        *,
        account_id: str,
        access_key_id: str,
        secret_access_key: str,
        bucket: str,
        endpoint: str = "",
    ) -> None:
        # Imported here so a laptop running in dev mode needs no boto3.
        import boto3
        from botocore.config import Config

        self.bucket = bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=endpoint or f"https://{account_id}.r2.cloudflarestorage.com",
            aws_access_key_id=access_key_id,
            aws_secret_access_key=secret_access_key,
            region_name="auto",
            config=Config(
                signature_version="s3v4",
                # A connection to storage that goes quiet is given up on and
                # tried again. boto3 waits a full minute before it decides
                # that, and on 17 December 2026 a customer's job sat still for
                # exactly that long. Storage answers in well under a second,
                # so these are generous.
                connect_timeout=5,
                read_timeout=15,
                retries={"max_attempts": 5, "mode": "standard"},
                # Newer boto3 adds a checksum header to every upload by
                # default, which R2 does not accept on all operations. Only
                # send one where the operation requires it.
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )
        self._links: dict[tuple[str, str], tuple[float, str]] = {}
        self._lock = threading.Lock()

    def put(self, key: str, path: Path, content_type: str) -> None:
        self._client.upload_file(
            str(path), self.bucket, key, ExtraArgs={"ContentType": content_type}
        )

    def fetch(self, key: str, dest: Path) -> None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        # To a temporary name first, so a download cut short never leaves a
        # half file that the next attempt would mistake for the whole thing.
        partial = dest.with_name(dest.name + ".part")
        self._client.download_file(self.bucket, key, str(partial))
        partial.replace(dest)

    def url(self, key: str, *, download_as: str | None = None) -> str:
        """A link to one file. With `download_as` the browser saves it under
        that name instead of playing it."""
        slot = (key, download_as or "")
        now = time.time()
        with self._lock:
            hit = self._links.get(slot)
            if hit and hit[0] > now:
                return hit[1]

        params = {"Bucket": self.bucket, "Key": key}
        if download_as:
            params["ResponseContentDisposition"] = f'attachment; filename="{download_as}"'
        link = self._client.generate_presigned_url(
            "get_object", Params=params, ExpiresIn=LINK_SECONDS
        )

        with self._lock:
            if len(self._links) > 20000:
                self._links = {k: v for k, v in self._links.items() if v[0] > now}
            self._links[slot] = (now + LINK_REUSE_SECONDS, link)
        return link

    def exists(self, key: str) -> bool:
        from botocore.exceptions import ClientError

        try:
            self._client.head_object(Bucket=self.bucket, Key=key)
            return True
        except ClientError as e:
            if e.response.get("ResponseMetadata", {}).get("HTTPStatusCode") == 404:
                return False
            raise

    def check(self) -> bool:
        try:
            self._client.head_bucket(Bucket=self.bucket)
            return True
        except Exception:  # noqa: BLE001 -- unreachable is unreachable, whatever the reason
            return False


class LocalStorage:
    """Files in a folder, for development without a bucket."""

    #: Where the API mounts the folder.
    MOUNT = "/files"

    def __init__(self, root: Path) -> None:
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        return self.root / key

    def put(self, key: str, path: Path, content_type: str) -> None:  # noqa: ARG002
        dest = self._path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, dest)

    def fetch(self, key: str, dest: Path) -> None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(self._path(key), dest)

    def url(self, key: str, *, download_as: str | None = None) -> str:  # noqa: ARG002
        return f"{self.MOUNT}/{quote(key)}"

    def exists(self, key: str) -> bool:
        return self._path(key).is_file()

    def check(self) -> bool:
        return self.root.is_dir()
