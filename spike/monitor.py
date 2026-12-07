"""Watching the service when nobody has the admin open.

The admin shows what is wrong to whoever is looking at it. This covers the
rest of the day: every few minutes it measures again what /health reports
(the database, the bucket, the disk), looks at the line and at recent
failures, and emails the addresses in ALERT_EMAIL through Resend.

Until RESEND_API_KEY and ALERT_EMAIL are both set it only writes to the log,
so nobody is emailed before someone has decided who should be.

A problem is emailed when it starts, again every ALERT_REPEAT_MINUTES while
it lasts, and once when it clears. A bad night is a handful of emails, not
one every five minutes.

What it cannot do is report its own server going down: if this process is
not running, neither is this. An outside uptime check on /health covers that.
"""

from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from net import post_json

log = logging.getLogger("admultiply.monitor")

# What each failing health check means, in words for the email.
CHECK_WORDS = {
    "database": "The database (Supabase) is not answering.",
    "storage": "File storage (Cloudflare R2) is not answering.",
    "disk": "The pipeline cannot write to its disk.",
    "ffmpeg": "FFmpeg is missing on the pipeline server.",
    "openai_key": "The OpenAI key is missing on the pipeline server.",
    "twelvelabs_key": "The TwelveLabs key is missing on the pipeline server.",
    "watermark": "The watermark image is missing on the pipeline server.",
    "settings": "The pipeline server is missing settings.",
    "running": "The pipeline is up but not taking uploads, because it was not ready when it started. Redeploy it on Railway once the other problems are fixed.",
}

Send = Callable[[str, str], None]


def resend(api_key: str, to: list[str], sender: str) -> Send:
    """A sender that emails through Resend's API."""

    def send(subject: str, text: str) -> None:
        post_json(
            "https://api.resend.com/emails",
            {"Authorization": f"Bearer {api_key}", "User-Agent": "admultiply-pipeline"},
            {"from": sender, "to": to, "subject": subject, "text": text},
            timeout=20,
            attempts=2,
        )

    return send


def _parse(ts: str) -> datetime | None:
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (AttributeError, TypeError, ValueError):
        return None


def look(
    store: Any,
    checks: dict[str, bool],
    *,
    now: datetime,
    failures_per_hour: int,
    wait_minutes: int,
) -> dict[str, str]:
    """Everything wrong right now, keyed so that the same problem is known
    again on the next look even when its numbers have changed."""
    found: dict[str, str] = {}
    for name, ok in checks.items():
        if not ok:
            found[f"health:{name}"] = CHECK_WORDS.get(name, f"The {name} check is failing.")

    # The rest is read from the database, so it waits until that answers.
    if not checks.get("database", True):
        return found

    failed = store.failures_since((now - timedelta(hours=1)).isoformat())
    if failed and failed[0] >= failures_per_hour:
        count, latest = failed
        words = f"{count} uploads failed in the last hour."
        if latest:
            words += f" The latest said: {latest[:200]}"
        found["failures"] = words

    since = _parse(store.oldest_waiting() or "")
    if since:
        waited = int((now - since).total_seconds() // 60)
        if waited >= wait_minutes:
            found["waiting"] = (
                f"The upload at the front of the line has waited {waited} minutes to start."
            )
    return found


class Alerts:
    """Decides what is worth an email: problems that are new, problems still
    there after the repeat interval, and problems that have cleared. Every
    email lists everything that is wrong at that moment, so one email is the
    whole picture."""

    def __init__(
        self,
        send: Send | None,
        *,
        repeat_s: int,
        admin_url: str,
        where: str,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._send = send
        self._repeat = repeat_s
        self._admin = admin_url
        self._where = where
        self._clock = clock
        # Problem key: (its words, when it was last emailed).
        self._open: dict[str, tuple[str, float]] = {}

    def update(self, found: dict[str, str]) -> tuple[str, str] | None:
        """Take one look's findings. Returns the email sent, or that would
        have been sent without an address, as (subject, text)."""
        now = self._clock()
        due = [k for k in found if k not in self._open or now - self._open[k][1] >= self._repeat]
        cleared = [self._open[k][0] for k in self._open if k not in found]
        self._open = {
            k: (words, now if k in due else self._open[k][1]) for k, words in found.items()
        }
        if not due and not cleared:
            return None

        if not found:
            subject = "AdMultiply: all clear"
        elif len(found) == 1:
            subject = f"AdMultiply needs a look: {next(iter(found.values()))}"
        else:
            subject = f"AdMultiply needs a look: {len(found)} problems"
        subject = subject[:140]

        lines: list[str] = []
        if found:
            lines += ["Wrong right now:", *[f"  • {w}" for w in found.values()], ""]
        if cleared:
            lines += ["Cleared since the last email:", *[f"  • {w}" for w in cleared], ""]
        stamp = datetime.fromtimestamp(now, timezone.utc).strftime("%d %b %Y, %H:%M UTC")
        lines += [
            f"Admin: {self._admin}",
            f"Checked by {self._where} at {stamp}.",
            "You get this because your address is in ALERT_EMAIL on the Railway service.",
        ]
        text = "\n".join(lines)

        log.error("alert: %s\n%s", subject, text)
        if self._send:
            try:
                self._send(subject, text)
            except Exception:  # noqa: BLE001 -- a lost email must not stop the watching
                log.exception("could not email the alert")
        return subject, text


def watch(
    store: Any,
    measure: Callable[[], dict[str, bool]],
    alerts: Alerts,
    *,
    every_s: int,
    stop: threading.Event,
    failures_per_hour: int,
    wait_minutes: int,
) -> None:
    """Look every `every_s` seconds until told to stop. The first look waits
    one interval, so a server that is still settling is not reported."""
    while not stop.wait(every_s):
        try:
            found = look(
                store,
                measure(),
                now=datetime.now(timezone.utc),
                failures_per_hour=failures_per_hour,
                wait_minutes=wait_minutes,
            )
            alerts.update(found)
        except Exception:  # noqa: BLE001 -- one bad look must not end the watching
            log.exception("monitor could not take a look")
