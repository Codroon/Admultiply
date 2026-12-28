"""HTTP front for the pipeline, so the dashboard can drive it.

    cd spike && PIPELINE_DEV=1 uvicorn api:app --port 8000 --reload

    POST /jobs                                multipart: file, id?, captions?, open_copy?
    GET  /jobs                                the caller's own jobs
    GET  /jobs/{id}                           stage, detail, slots, finished cuts
    POST /jobs/{id}/variations/{i}/refine     re-cut one variation (paid plans)
    POST /jobs/{id}/variations/{i}/version/{n}
    POST /jobs/{id}/variations/{i}/open/{n}   the same cut, for browsers with no MP4
    GET  /refine-options
    GET  /health

Every job route needs `Authorization: Bearer <the customer's Supabase access
token>`. Who the customer is, which plan they are on and whether they have a
token to spend are all read from Supabase by this server. The browser is not
asked and is not believed.

How a job moves:

    upload arrives -> a token is reserved and a row is written (reserve_job)
                   -> the video is copied to storage
                   -> the row is marked 'queued'
    a worker here  -> takes the oldest queued row (claim_job)
                   -> runs the pipeline, saying "still on it" as it goes
                   -> each finished cut is stored twice: clean at full size,
                      and low res with the watermark
                   -> the row is marked 'ready'

The row in the database is the job. This process holds nothing that cannot be
rebuilt from it, so a restart loses no customer's work: a job that was being
worked on stops saying "still on it", and is put back in the line.

Configuration, all from the environment so the same code runs on a laptop and
on Railway:

    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY     required
    SUPABASE_ANON_KEY                           optional, used to check logins
    R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY, R2_BUCKET             required
    OPENAI_API_KEY, TWELVELABS_API_KEY          required
    DATA_DIR             working files and the analysis cache (a volume)
    ALLOWED_ORIGINS      comma separated origins the dashboard is served from;
                         a `*` in an entry matches one label, for preview URLs
    MAX_UPLOAD_MB        largest source file accepted, default 500
    MAX_SOURCE_SECONDS   longest source video accepted, default 90 (the
                         shortest is 15, see assemble.py)
    MAX_CONCURRENT_JOBS  jobs worked on at once; the rest wait, default 2
    MAX_ACTIVE_PER_USER  jobs one customer may have in flight, default 2
    MAX_JOBS_PER_HOUR    uploads accepted per hour, everyone together, default 60
    REFINE_CONCURRENCY   re-cuts worked on at once, default 2
    FFMPEG_THREADS       threads each render may use; unset means FFmpeg's own
                         choice, which on a server can exhaust memory
    PIPELINE_DEV=1       a laptop with no accounts and no bucket: one pretend
                         customer, files in a folder. Never set on a server.
"""

from __future__ import annotations

import copy
import hashlib
import logging
import os
import re
import shutil
import socket
import tempfile
import threading
import time
import traceback
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from assemble import GRACE, MIN_AD_SECONDS
from config import setting
from director import MAX_REFINES, REFINE_INTENTS, Direction, NotEnough
from ffmpeg_tools import binary, probe, run as ffrun
from monitor import Alerts, resend, watch
from pipeline import Options, refine as pipeline_refine, run
from render import (
    WATERMARK_IMAGE,
    WATERMARK_MIDDLE_IMAGE,
    RenderResult,
    make_open_copy,
    make_preview,
)
from storage import LocalStorage, R2Storage
from store import LocalStore, StoreError, SupabaseStore, now_iso

log = logging.getLogger("admultiply")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

# --------------------------------------------------------------------------- #
# Deployment settings
# --------------------------------------------------------------------------- #


def _env_int(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, default)))
    except ValueError:
        return default


# Working files and the analysis cache. On Railway this is a mounted volume.
# Nothing a customer needs is kept only here any more: the videos are in
# storage and the jobs are in the database. What the volume still buys is the
# cache, which is what makes a re-cut cost a fraction of a fresh analysis.
DATA_DIR = Path(os.environ.get("DATA_DIR") or Path(__file__).resolve().parent)
JOBS_DIR = DATA_DIR / "jobs"
JOBS_DIR.mkdir(parents=True, exist_ok=True)

# The dashboard's origin has to be listed here or the browser will not let it
# read anything this API returns. Trailing slashes are stripped because an
# origin never has one and a pasted URL often does.
ALLOWED_ORIGINS = [
    o.strip().rstrip("/")
    for o in os.environ.get(
        "ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if o.strip()
]

MAX_UPLOAD_MB = _env_int("MAX_UPLOAD_MB", 500)
MAX_SOURCE_SECONDS = _env_int("MAX_SOURCE_SECONDS", 90)
MAX_CONCURRENT_JOBS = _env_int("MAX_CONCURRENT_JOBS", 2)
MAX_ACTIVE_PER_USER = _env_int("MAX_ACTIVE_PER_USER", 2)
# Every upload spends real money with TwelveLabs and OpenAI. Tokens bound what
# one customer can spend; this bounds what all of them can spend in an hour,
# so a mistake or an attack has a ceiling.
MAX_JOBS_PER_HOUR = _env_int("MAX_JOBS_PER_HOUR", 60)
REFINE_CONCURRENCY = _env_int("REFINE_CONCURRENCY", 2)

# How the waiting line keeps itself honest. A worker touches its job every
# HEARTBEAT_S. A job untouched for STALE_S belonged to a server that stopped,
# and goes back in the line, MAX_ATTEMPTS times at most.
HEARTBEAT_S = 20
STALE_S = 150
UPLOAD_STALE_S = 900
MAX_ATTEMPTS = 3
IDLE_POLL_S = 5
# Watching, see monitor.py. Thresholds are settings so they can be tuned on
# Railway without a deploy.
MONITOR_EVERY_S = _env_int("MONITOR_EVERY_S", 300)
ALERT_FAILURES_PER_HOUR = _env_int("ALERT_FAILURES_PER_HOUR", 3)
ALERT_WAIT_MINUTES = _env_int("ALERT_WAIT_MINUTES", 15)
ALERT_REPEAT_MINUTES = _env_int("ALERT_REPEAT_MINUTES", 60)
# A re-cut still marked as running after this long is not running.
REFINE_STALE_S = 900

DEV = setting("PIPELINE_DEV").lower() in ("1", "true", "yes")

# An entry may contain `*`, which stands for one label of letters, digits and
# hyphens. That is for Vercel, which gives every build its own address such as
# admultiply-k3f9x2-team.vercel.app; those cannot be listed one by one.
_EXACT_ORIGINS = [o for o in ALLOWED_ORIGINS if "*" not in o]
_ORIGIN_REGEX = (
    "|".join(
        "^" + re.escape(o).replace(r"\*", "[a-z0-9-]+") + "$"
        for o in ALLOWED_ORIGINS
        if "*" in o
    )
    or None
)

# --------------------------------------------------------------------------- #
# Accounts and storage
# --------------------------------------------------------------------------- #


def _connect():
    """The store and the storage this process will use, and what is missing.

    Fails closed. Without PIPELINE_DEV, anything missing leaves both as None,
    /health reports it, and every job route answers 503. A server that came up
    without its Supabase settings must never fall back to the open, one
    customer mode a laptop uses.
    """
    if DEV:
        log.warning("PIPELINE_DEV is on: one pretend customer, no login, files on local disk")
        return (
            LocalStore(plan=setting("DEV_PLAN", "free")),
            LocalStorage(DATA_DIR / "store"),
            [],
        )

    missing = [
        name
        for name in (
            "SUPABASE_URL",
            "SUPABASE_SERVICE_ROLE_KEY",
            "R2_ACCOUNT_ID",
            "R2_ACCESS_KEY_ID",
            "R2_SECRET_ACCESS_KEY",
        )
        if not setting(name)
    ]
    if missing:
        return None, None, missing

    return (
        SupabaseStore(
            setting("SUPABASE_URL"),
            setting("SUPABASE_SERVICE_ROLE_KEY"),
            setting("SUPABASE_ANON_KEY") or setting("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
        ),
        R2Storage(
            account_id=setting("R2_ACCOUNT_ID"),
            access_key_id=setting("R2_ACCESS_KEY_ID"),
            secret_access_key=setting("R2_SECRET_ACCESS_KEY"),
            bucket=setting("R2_BUCKET", "admultiply-media"),
            endpoint=setting("R2_ENDPOINT"),
        ),
        [],
    )


store, storage, _MISSING = _connect()

WORKER_ID = f"{socket.gethostname()}-{uuid.uuid4().hex[:6]}"

# What the customer reads while they wait. Written for a person, not a log.
DETAIL = {
    "queued": "Waiting for a worker…",
    "probing": "Reading your video…",
    "analyzing": "Watching the footage…",
    "transcribing": "Listening to every word…",
    "understanding": "Understanding the story…",
    "planning": "Writing your storylines…",
    "subtitles": "Taking the subtitles out…",
    "ready": "",
}

_SAFE_ID = re.compile(r"[^A-Za-z0-9_-]")
_SLUG = re.compile(r"[^a-z0-9]+")

# What reserve_job's refusals mean, as a status and a sentence.
REFUSALS = {
    "P0001": (402, "You have no tokens left this month."),
    "P0002": (403, "We could not find your account. Please sign in again."),
    "P0003": (
        429,
        "You already have videos processing. Wait for one to finish, then upload the next.",
    ),
    "P0004": (429, "AdMultiply is busy right now. Please try again in a few minutes."),
    "23505": (409, "That upload was already received."),
}

GENERIC_FAILURE = (
    "Something went wrong while we were working on your video. "
    "Your token has been returned. Please try again."
)

# --------------------------------------------------------------------------- #
# Who is asking
# --------------------------------------------------------------------------- #

# A login checked with Supabase is good for a minute, and a plan for fifteen
# seconds. The dashboard asks about a job every two seconds; without these,
# every one of those would be two more round trips to Supabase. Fifteen
# seconds is also the longest a customer waits, after paying, for their
# downloads to unlock.
_users: dict[str, tuple[float, dict]] = {}
_accounts: dict[str, tuple[float, dict]] = {}
_cache_lock = threading.Lock()
USER_TTL_S = 60
ACCOUNT_TTL_S = 15


def _user_for(token: str) -> dict | None:
    key = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = time.time()
    with _cache_lock:
        hit = _users.get(key)
        if hit and hit[0] > now:
            return hit[1]
    user = store.user_for_token(token)
    if user:
        with _cache_lock:
            if len(_users) > 5000:
                for k in [k for k, v in _users.items() if v[0] <= now]:
                    _users.pop(k, None)
            _users[key] = (now + USER_TTL_S, user)
    return user


def _account(user_id: str, *, fresh: bool = False) -> dict:
    now = time.time()
    if not fresh:
        with _cache_lock:
            hit = _accounts.get(user_id)
            if hit and hit[0] > now:
                return hit[1]
    try:
        account = store.account(user_id)
    except StoreError:
        # Cannot read the plan: treat as Free. A fault must never be a way to
        # get paid features.
        log.exception("could not read the account for %s", user_id)
        return {"plan": "free", "hd": False, "tokens": 0}
    with _cache_lock:
        if len(_accounts) > 5000:
            for k in [k for k, v in _accounts.items() if v[0] <= now]:
                _accounts.pop(k, None)
        _accounts[user_id] = (now + ACCOUNT_TTL_S, account)
    return account


def _bearer(request: Request) -> str:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    return token.strip() if scheme.lower() == "bearer" else ""


def current_user(request: Request) -> dict:
    """The signed in customer, or a refusal. Every job route depends on it."""
    if store is None or storage is None:
        raise HTTPException(503, "AdMultiply is not available right now. Please try again shortly.")
    known = getattr(request.state, "user", None)
    if known:
        return known
    token = _bearer(request)
    if not token and not DEV:
        raise HTTPException(401, "Please sign in again.")
    try:
        user = _user_for(token)
    except StoreError:
        log.exception("could not check a login")
        raise HTTPException(503, "We could not check your sign in. Please try again.") from None
    if not user:
        raise HTTPException(401, "Your session has ended. Please sign in again.")
    return user


# --------------------------------------------------------------------------- #
# Jobs being worked on here
# --------------------------------------------------------------------------- #


class Live:
    """One job this process is working on.

    The database row is the job. This is the copy being written to while the
    pipeline runs, kept so that the dashboard's questions about a job in
    progress are answered from memory rather than with a query each time.
    """

    def __init__(self, row: dict) -> None:
        self.row = row
        self.lock = threading.Lock()
        self.state: dict = {
            "stage": "queued",
            "detail": DETAIL["queued"],
            "category": None,
            "product": None,
            "planned": [],
            "variations": [],
            "warnings": [],
            "error": None,
            # Measured when the upload arrived. Carried so the library can
            # say how long the original was.
            "source_s": (row.get("state") or {}).get("source_s"),
            # The browser that sent this cannot play an MP4, so each cut gets
            # its open format copy as soon as it exists.
            "open": bool((row.get("state") or {}).get("open")),
        }

    def snapshot(self) -> dict:
        with self.lock:
            return copy.deepcopy(self.state)


_live: dict[str, Live] = {}
_uploading: set[str] = set()
_live_lock = threading.Lock()

# Renders are heavy, so only so many jobs run at once. Re-cuts have their own
# allowance: one is a single short render, and a paying customer waiting on a
# ten second change should not sit behind somebody else's full upload.
_slots = threading.BoundedSemaphore(MAX_CONCURRENT_JOBS)
_refine_slots = threading.BoundedSemaphore(REFINE_CONCURRENCY)
_wake = threading.Event()
_stopping = threading.Event()


def _work_dir(job_id: str) -> Path:
    return JOBS_DIR / job_id


def _key(user_id: str, job_id: str, name: str) -> str:
    return f"users/{user_id}/{job_id}/{name}"


def _persist(job_id: str, patch: dict, *, attempts: int = 2) -> bool:
    """Write to the job's row. A failure here is logged, not raised: one lost
    progress line must not fail a job that is otherwise going well."""
    if _stopping.is_set():
        return False
    try:
        store.update_job(job_id, patch, attempts=attempts)
        return True
    except StoreError:
        log.exception("could not save job %s", job_id)
        return False


def _customer_reason(error: Exception) -> str:
    """What to tell the customer when a job fails.

    Almost everything the pipeline raises is written for whoever reads the
    log: a provider's error body, FFmpeg's last lines, a missing setting. None
    of that belongs in front of a customer, so they get one plain sentence
    and the log gets the rest. The exception is the one failure that is about
    their video and that they can act on.
    """
    if isinstance(error, NotEnough):
        return (
            "We could not find two different clips worth running in this video, "
            "so your token has been returned. A longer ad, or one with more "
            "going on in it, gives us more to work with."
        )
    return GENERIC_FAILURE


# --------------------------------------------------------------------------- #
# Storing a finished cut
# --------------------------------------------------------------------------- #


def _poster(clip: Path) -> Path | None:
    """One frame, half a second in, so the card has a picture before play."""
    out = clip.with_suffix(".jpg")
    try:
        ffrun([
            binary("ffmpeg"), "-y", "-v", "error",
            "-ss", "0.5", "-i", str(clip),
            "-frames:v", "1", "-q:v", "3",
            str(out),
        ])
        return out
    except RuntimeError:
        return None


def _store_version(
    user_id: str,
    job_id: str,
    clip: RenderResult,
    why: dict,
    *,
    n: int,
    instruction: str | None,
) -> dict:
    """Put one cut in storage, both copies, and describe it.

    What is recorded is where each file lives, never a link to it. Links are
    made when somebody asks, for that somebody, from their plan at that
    moment. It is what lets a Free customer who upgrades find their existing
    cuts already there in hi res with no watermark.
    """
    master = clip.output
    preview = make_preview(master)
    poster = _poster(master)

    hd_key = _key(user_id, job_id, master.name)
    preview_key = _key(user_id, job_id, preview.name)
    storage.put(hd_key, master, "video/mp4")
    storage.put(preview_key, preview, "video/mp4")
    poster_key = ""
    if poster:
        poster_key = _key(user_id, job_id, poster.name)
        storage.put(poster_key, poster, "image/jpeg")

    return {
        "n": n,
        "title": why.get("title", ""),
        "logline": why.get("logline", ""),
        "duration_s": round(clip.duration, 2),
        "instruction": instruction,
        "hd_key": hd_key,
        "preview_key": preview_key,
        "poster_key": poster_key,
        # The low res copy carries the wordmark across its middle. Cuts made
        # before it did have no such line, and for those the player still
        # draws the word itself.
        "marked": True,
        # Which parts of the ad it shows. The next re-cut starts from here.
        "picks": why.get("picks") or [],
    }


# --------------------------------------------------------------------------- #
# The same cut in an open format
# --------------------------------------------------------------------------- #

# Made when a browser says it cannot play the MP4, and not before: nearly
# everyone can, and they should not wait or pay for a copy they never use. Kept
# next to the MP4 under the same name, so whether one exists is a question for
# storage and nothing about it has to be written to the job.
_open_slots = threading.BoundedSemaphore(2)
_open_guard = threading.Lock()
_open_locks: dict[str, threading.Lock] = {}
_open_known: set[str] = set()


def _watch_key(version: dict, hd: bool) -> str:
    """The file a customer watches. This is where the plan is enforced."""
    return version["hd_key"] if hd else version["preview_key"]


def _open_copy(key: str) -> str:
    """Where the open format copy of an MP4 is, making it if there is none.

    Two people never make the same one: the second waits for the first and
    is given what it made.
    """
    made = key.rsplit(".", 1)[0] + ".webm"
    with _open_guard:
        if made in _open_known:
            return made
        lock = _open_locks.setdefault(made, threading.Lock())
    with lock:
        with _open_guard:
            if made in _open_known:
                return made
        if not storage.exists(made):
            with _open_slots, tempfile.TemporaryDirectory(
                prefix="open-", dir=JOBS_DIR, ignore_cleanup_errors=True
            ) as folder:
                clip = Path(folder) / "clip.mp4"
                storage.fetch(key, clip)
                storage.put(made, make_open_copy(clip, Path(folder) / "clip.webm"), "video/webm")
        with _open_guard:
            if len(_open_known) > 20000:
                _open_known.clear()
            _open_known.add(made)
            _open_locks.pop(made, None)
    return made


def _open_copy_early(user_id: str, version: dict) -> None:
    """Get one ready before it is asked for. Nothing depends on it: if this
    fails, the copy is made when the player asks."""
    try:
        _open_copy(_watch_key(version, bool(_account(user_id).get("hd"))))
    except Exception:  # noqa: BLE001 -- a head start, not a promise
        log.exception("could not prepare an open format copy early")


# --------------------------------------------------------------------------- #
# What the dashboard is shown
# --------------------------------------------------------------------------- #


def _age_seconds(stamp: str | None) -> float:
    if not stamp:
        return 0.0
    try:
        then = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except ValueError:
        return 0.0
    return (datetime.now(timezone.utc) - then).total_seconds()


def _present_version(version: dict, strategy: str, hd: bool) -> dict:
    """One version, as links, for one customer.

    This is where the plan is enforced. A Free customer's player and their
    download are the low res, watermarked copy, and the link to the clean one
    is simply never made for them.
    """
    name = _SLUG.sub("-", (strategy or "micro-ad").lower()).strip("-") or "micro-ad"
    suffix = f"-v{version['n']}" if version.get("n", 1) > 1 else ""
    return {
        "n": version.get("n", 1),
        "title": version.get("title", ""),
        "logline": version.get("logline", ""),
        "duration_s": version.get("duration_s", 0),
        "instruction": version.get("instruction"),
        "url": storage.url(_watch_key(version, hd)),
        # The word across the middle is in the file already.
        "marked": bool(version.get("marked")) and not hd,
        "poster": storage.url(version["poster_key"]) if version.get("poster_key") else "",
        "download_hd": (
            storage.url(version["hd_key"], download_as=f"{name}{suffix}.mp4") if hd else None
        ),
        "download_preview": storage.url(
            version["preview_key"], download_as=f"{name}{suffix}-low-res.mp4"
        ),
    }


def _present_variation(variation: dict | None, hd: bool) -> dict | None:
    if not variation:
        return None
    versions = [
        _present_version(v, variation.get("strategy", ""), hd)
        for v in variation.get("versions", [])
    ]
    if not versions:
        return None
    active = min(max(int(variation.get("active", 0)), 0), len(versions) - 1)

    status = variation.get("status", "ready")
    refine_error = variation.get("refine_error")
    if status == "refining" and _age_seconds(variation.get("refining_since")) > REFINE_STALE_S:
        # The server doing this re-cut stopped before it finished.
        status = "ready"
        refine_error = "That re-cut did not finish. Please try again."

    return {
        "id": variation.get("id", ""),
        "strategy": variation.get("strategy", ""),
        "status": status,
        "versions": versions,
        "active": active,
        "refines_used": variation.get("refines_used", 0),
        "refine_error": refine_error,
        # The top level mirrors the active version, which is what the player shows.
        **{k: versions[active][k] for k in (
            "title", "logline", "duration_s", "url", "poster", "marked",
            "download_hd", "download_preview",
        )},
    }


def _present(
    row: dict, account: dict, *, state: dict | None = None, place: bool = True
) -> dict:
    """A job, as one customer is allowed to see it. `place` off skips asking
    where a waiting job stands in the line, for the answer to the upload
    itself, which has only just joined it."""
    state = state if state is not None else (row.get("state") or {})
    hd = bool(account.get("hd"))
    status = row.get("status", "queued")

    stage = state.get("stage") or "queued"
    detail = state.get("detail") or ""
    if status in ("uploading", "queued"):
        stage = "queued"
        detail = DETAIL["queued"]
        if status == "queued" and place:
            ahead = store.ahead_of(row.get("created_at") or now_iso())
            if ahead:
                detail = (
                    "Waiting in line, 1 video ahead of yours…"
                    if ahead == 1
                    else f"Waiting in line, {ahead} videos ahead of yours…"
                )
    elif status == "failed":
        stage = "failed"
    elif status == "ready":
        stage = "ready"

    return {
        "id": row["id"],
        "stage": stage,
        "detail": detail,
        "file_name": row.get("file_name", ""),
        "created_at": row.get("created_at"),
        "error": state.get("error"),
        "category": state.get("category"),
        "product": state.get("product"),
        "planned": state.get("planned") or [],
        "variations": [_present_variation(v, hd) for v in (state.get("variations") or [])],
        "warnings": state.get("warnings") or [],
        # One sentence for the customer about this set of cuts, or nothing.
        "note": state.get("note") or "",
        "source_s": state.get("source_s"),
        # Which copy the links above point at, so the dashboard can say so.
        "quality": "hd" if hd else "low",
    }


def _owned(job_id: str, user: dict) -> tuple[dict, dict | None]:
    """A job, if it belongs to the caller. Someone else's job and a job that
    does not exist are the same answer, so ids cannot be probed."""
    with _live_lock:
        live = _live.get(job_id)
    if live is not None:
        if live.row["user_id"] != user["id"]:
            raise HTTPException(404, "No such job")
        return live.row, live.snapshot()
    try:
        row = store.get_job(job_id)
    except StoreError:
        log.exception("could not read job %s", job_id)
        raise HTTPException(503, "We could not load that right now. Please try again.") from None
    if not row or row["user_id"] != user["id"]:
        raise HTTPException(404, "No such job")
    return row, None


# --------------------------------------------------------------------------- #
# The worker
# --------------------------------------------------------------------------- #


def _process(row: dict) -> None:
    job_id, user_id = row["id"], row["user_id"]
    work = _work_dir(job_id)
    work.mkdir(parents=True, exist_ok=True)
    live = Live({**row, "status": "processing"})
    with _live_lock:
        _live[job_id] = live

    def save() -> None:
        _persist(job_id, {"state": live.snapshot()})

    def progress(stage: str, detail: str) -> None:
        if stage == "rendering":
            # The cuts render together, so the pipeline reports how many are
            # finished rather than which one is running.
            done, _, total = detail.partition(" of ")
            text = (
                f"{done} of {total} cuts ready…"
                if done.isdigit() and done != "0"
                else DETAIL.get(detail, "Cutting your micro-ads…")
            )
        else:
            text = DETAIL.get(stage, detail)
        with live.lock:
            live.state.update(stage=stage, detail=text)
        save()

    def on_plan(variations: list[dict], direction: Direction) -> None:
        # Size the slots now that the count is known. The cuts render in
        # parallel and land in any order, so each one is placed at its own
        # index; a slot still waiting stays null, which the dashboard reads as
        # "not ready yet". There are three of them, or two when a third would
        # have been a repeat, and the note then says so.
        with live.lock:
            live.state.update(
                category=direction.format,
                product=direction.product,
                planned=[
                    {"strategy": v["strategy"], "title": v["title"], "logline": v["logline"]}
                    for v in variations
                ],
                variations=[None] * len(variations),
                note=direction.note,
            )
        save()

    def on_clip(index: int, clip: RenderResult, why: dict) -> None:
        version = _store_version(user_id, job_id, clip, why, n=1, instruction=None)
        entry = {
            "id": f"{job_id}_v{index}",
            "strategy": clip.strategy,
            "status": "ready",
            # Re-cuts add versions rather than replacing the clip, so nothing
            # a customer liked is ever destroyed by asking for a change.
            "versions": [version],
            "active": 0,
            "refines_used": 0,
            "refine_error": None,
        }
        with live.lock:
            slots = live.state.setdefault("variations", [])
            # on_plan sizes this, but never trust that: a short list here
            # would silently drop a finished cut.
            while len(slots) <= index:
                slots.append(None)
            slots[index] = entry
        save()
        if live.state.get("open"):
            threading.Thread(target=_open_copy_early, args=(user_id, version), daemon=True).start()

    try:
        suffix = Path(row.get("source_key") or "source.mp4").suffix or ".mp4"
        source = work / f"source{suffix}"
        if not source.exists():
            # Taken over from a server that stopped, or uploaded through a
            # different copy of this one. Either way the video is in storage.
            storage.fetch(row["source_key"], source)

        opts = Options(
            visual=True,
            captions=bool((row.get("options") or {}).get("captions", False)),
            # Never burned into the master. The watermark belongs to the low
            # res copy, which make_preview produces from each finished cut.
            watermark=None,
        )
        result = run(source, work, opts, progress, on_plan=on_plan, on_clip=on_clip)

        with live.lock:
            live.state.update(
                stage="ready",
                detail="",
                report=result.report(),
                warnings=result.warnings,
                source_s=round(result.source.duration, 1),
            )
        saved = _persist(
            job_id,
            {
                "status": "ready",
                "state": live.snapshot(),
                "worker": None,
                "finished_at": now_iso(),
            },
            attempts=4,
        )
        if not saved and not _stopping.is_set():
            # The work is done and stored but the row does not say so. Left
            # alone it would be picked up as abandoned and done again, which
            # costs money but loses nothing. Say so loudly.
            log.error("job %s finished but could not be marked ready", job_id)
        log.info("job %s ready in %.0fs", job_id, result.wall_s)
    except Exception as e:  # noqa: BLE001 -- anything the pipeline raises is the job's failure reason
        log.error("job %s failed: %s\n%s", job_id, e, traceback.format_exc())
        if not _stopping.is_set():
            try:
                store.fail_job(job_id, _customer_reason(e))
            except StoreError:
                log.exception("could not mark job %s failed", job_id)
    finally:
        with _live_lock:
            _live.pop(job_id, None)
        with _cache_lock:
            _accounts.pop(user_id, None)
        # The working folder is not where anything lives. Clearing it is what
        # keeps the disk from filling up one upload at a time.
        if not _stopping.is_set():
            shutil.rmtree(work, ignore_errors=True)


def _work(row: dict) -> None:
    try:
        _process(row)
    finally:
        _slots.release()
        _wake.set()


def _dispatch() -> None:
    """Take waiting jobs, as many at once as there are slots."""
    while not _stopping.is_set():
        _slots.acquire()
        row = None
        try:
            row = store.claim_job(WORKER_ID)
        except StoreError:
            log.exception("could not ask for the next job")
        if row is None:
            _slots.release()
            _wake.wait(IDLE_POLL_S)
            _wake.clear()
            continue
        log.info("job %s claimed (attempt %s)", row["id"], row.get("attempts"))
        threading.Thread(target=_work, args=(row,), daemon=True).start()


def _keep_alive() -> None:
    """Say "still on it" for every job in hand, and tidy up after servers
    that stopped."""
    last_recover = 0.0
    while not _stopping.wait(HEARTBEAT_S):
        with _live_lock:
            mine = list(_live) + list(_uploading)
        try:
            store.heartbeat(mine)
        except StoreError:
            log.exception("could not send heartbeat")
        if time.time() - last_recover >= 60:
            last_recover = time.time()
            try:
                touched = store.recover_jobs(
                    stale_seconds=STALE_S,
                    upload_seconds=UPLOAD_STALE_S,
                    max_attempts=MAX_ATTEMPTS,
                )
                if touched:
                    log.warning("put %s abandoned job(s) back in line", touched)
                    _wake.set()
            except StoreError:
                log.exception("could not recover abandoned jobs")


# --------------------------------------------------------------------------- #
# Readiness
# --------------------------------------------------------------------------- #


def _readiness() -> dict[str, bool]:
    """What this instance needs before it can take a job.

    Railway calls /health before sending traffic to a new deploy. Answering
    "ok" unconditionally would let a container with no FFmpeg, a key missing
    from its variables, or a database without this version's tables go live
    and fail on the first upload instead.
    """
    checks: dict[str, bool] = {}
    try:
        binary("ffmpeg")
        binary("ffprobe")
        checks["ffmpeg"] = True
    except Exception:  # noqa: BLE001 -- missing is missing, whatever the reason
        checks["ffmpeg"] = False
    checks["openai_key"] = bool(setting("OPENAI_API_KEY"))
    checks["twelvelabs_key"] = bool(setting("TWELVELABS_API_KEY"))
    checks["watermark"] = WATERMARK_IMAGE.exists() and WATERMARK_MIDDLE_IMAGE.exists()
    try:
        test = JOBS_DIR / ".write-test"
        test.write_text("ok", encoding="utf-8")
        test.unlink()
        checks["disk"] = True
    except OSError:
        checks["disk"] = False
    checks["settings"] = not _MISSING
    checks["database"] = bool(store and store.check())
    checks["storage"] = bool(storage and storage.check())
    return checks


_READY: dict[str, bool] = {}
_RUNNING = False


def _measure() -> dict[str, bool]:
    """Readiness again, for the parts that can change while the server runs.

    /health used to report what was true at startup for as long as the server
    lived, so a bucket or a database that stopped answering an hour later
    still read as fine, in the admin as well. Once the server is taking
    uploads its /health follows these numbers. One that never became ready
    keeps saying so: its workers were never started, and an "ok" would hide
    that.
    """
    fresh = dict(_READY)
    fresh["database"] = bool(store and store.check())
    fresh["storage"] = bool(storage and storage.check())
    try:
        test = JOBS_DIR / ".write-test"
        test.write_text("ok", encoding="utf-8")
        test.unlink()
        fresh["disk"] = True
    except OSError:
        fresh["disk"] = False
    if _RUNNING:
        _READY.update(fresh)
    return {**fresh, "running": _RUNNING}


def _alerts() -> Alerts:
    key = setting("RESEND_API_KEY")
    to = [a.strip() for a in setting("ALERT_EMAIL").split(",") if a.strip()]
    send = None
    if key and to:
        send = resend(key, to, setting("ALERT_FROM", "AdMultiply alerts <noreply@admultiply.io>"))
        log.info("alerts are emailed to %s address(es)", len(to))
    else:
        log.info("alerts go to the log only; set RESEND_API_KEY and ALERT_EMAIL to email them")
    return Alerts(
        send,
        repeat_s=ALERT_REPEAT_MINUTES * 60,
        admin_url=setting("ADMIN_URL", "https://admultiply.io/admin"),
        where=WORKER_ID,
    )


@asynccontextmanager
async def lifespan(_: FastAPI):
    global _READY, _RUNNING
    _READY = await run_in_threadpool(_readiness)
    if _MISSING:
        log.error("not configured, missing: %s", ", ".join(_MISSING))
    if all(_READY.values()):
        threading.Thread(target=_dispatch, daemon=True, name="dispatch").start()
        threading.Thread(target=_keep_alive, daemon=True, name="keep-alive").start()
        _RUNNING = True
        log.info(
            "ready as %s: %s job(s) at once, %s re-cut(s) at once",
            WORKER_ID, MAX_CONCURRENT_JOBS, REFINE_CONCURRENCY,
        )
    else:
        log.error("not ready: %s", {k: v for k, v in _READY.items() if not v})
    # Watches whether or not this server became ready: one that did not is
    # the first thing worth telling someone about.
    if store is not None:
        threading.Thread(
            target=watch,
            args=(store, _measure, _alerts()),
            kwargs={
                "every_s": MONITOR_EVERY_S,
                "stop": _stopping,
                "failures_per_hour": ALERT_FAILURES_PER_HOUR,
                "wait_minutes": ALERT_WAIT_MINUTES,
            },
            daemon=True,
            name="monitor",
        ).start()
    yield
    # Stopping, usually for a deploy. Hand back whatever is in progress so the
    # next server picks it up at once rather than after the heartbeat lapses.
    with _live_lock:
        handing_back = list(_live)
    _stopping.set()
    _wake.set()
    for job_id in handing_back:
        try:
            store.update_job(
                job_id,
                {
                    "status": "queued",
                    "worker": None,
                    "state": {"stage": "queued", "detail": DETAIL["queued"]},
                },
            )
            log.warning("job %s handed back to the line on shutdown", job_id)
        except StoreError:
            log.exception("could not hand back job %s", job_id)


app = FastAPI(title="AdMultiply pipeline", version="1.0", lifespan=lifespan)


@app.middleware("http")
async def refuse_early(request: Request, call_next):
    """Turn away an upload that will be refused, before receiving it.

    The framework reads the whole request body before a route runs. Without
    this, somebody with no login could make the server receive 500 MB only to
    be told no, as many times as they liked.
    """
    # The path as it was asked for. `request.url` is put together from the Host
    # header, which is whatever the caller cares to write there.
    if request.method == "POST" and request.scope["path"].rstrip("/") == "/jobs":
        if store is None or storage is None:
            return JSONResponse(
                {"detail": "AdMultiply is not available right now. Please try again shortly."},
                status_code=503,
            )
        declared = request.headers.get("content-length", "")
        # A little over the limit, for the form's own overhead around the file.
        if declared.isdigit() and int(declared) > (MAX_UPLOAD_MB + 2) * 1024 * 1024:
            return JSONResponse(
                {
                    "detail": f"That file is over {MAX_UPLOAD_MB} MB. "
                    "Please export a smaller version and try again."
                },
                status_code=413,
            )
        token = _bearer(request)
        if not token and not DEV:
            return JSONResponse({"detail": "Please sign in again."}, status_code=401)
        try:
            user = await run_in_threadpool(_user_for, token)
        except StoreError:
            return JSONResponse(
                {"detail": "We could not check your sign in. Please try again."},
                status_code=503,
            )
        if not user:
            return JSONResponse(
                {"detail": "Your session has ended. Please sign in again."}, status_code=401
            )
        request.state.user = user
    return await call_next(request)


# Added after the function above so that it wraps it. A refusal from there
# still has to carry the CORS headers, or the browser hides it from the
# dashboard and the customer is told the service is unreachable.
app.add_middleware(
    CORSMiddleware,
    allow_origins=_EXACT_ORIGINS,
    allow_origin_regex=_ORIGIN_REGEX,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------------- #
# Routes
# --------------------------------------------------------------------------- #


@app.post("/jobs")
def create_job(
    file: UploadFile = File(...),
    id: str = Form(""),
    captions: bool = Form(False),
    open_copy: bool = Form(False),
    user: dict = Depends(current_user),
) -> dict:
    suffix = Path(file.filename or "upload.mp4").suffix.lower() or ".mp4"
    if suffix not in (".mp4", ".mov", ".m4v", ".avi", ".webm"):
        raise HTTPException(415, "Please upload an MP4, MOV or AVI")

    job_id = _SAFE_ID.sub("", id)[:40] or f"job_{uuid.uuid4().hex[:10]}"
    file_name = (file.filename or f"upload{suffix}")[:200]

    # The token is taken here, with the checks that decide whether this upload
    # may start at all. From this line on, every way out that is not a queued
    # job goes through fail_job, which gives it back.
    try:
        grant = store.reserve_job(
            user["id"], job_id, file_name, captions,
            max_active=MAX_ACTIVE_PER_USER, max_per_hour=MAX_JOBS_PER_HOUR,
        )
    except StoreError as e:
        if e.code in REFUSALS:
            status, message = REFUSALS[e.code]
            raise HTTPException(status, message) from None
        log.exception("could not reserve job %s", job_id)
        raise HTTPException(503, "We could not start that upload. Please try again.") from None

    with _live_lock:
        _uploading.add(job_id)

    def refuse(status: int, message: str) -> HTTPException:
        try:
            store.fail_job(job_id, message)
        except StoreError:
            log.exception("could not return the token for job %s", job_id)
        shutil.rmtree(_work_dir(job_id), ignore_errors=True)
        return HTTPException(status, message)

    try:
        work = _work_dir(job_id)
        work.mkdir(parents=True, exist_ok=True)
        source = work / f"source{suffix}"
        limit = MAX_UPLOAD_MB * 1024 * 1024
        written = 0
        with source.open("wb") as out:
            while chunk := file.file.read(1024 * 1024):
                written += len(chunk)
                if written > limit:
                    break
                out.write(chunk)
        if written > limit:
            raise refuse(
                413,
                f"That file is over {MAX_UPLOAD_MB} MB. Please export a smaller version and try again.",
            )

        try:
            info = probe(source)
        except Exception:  # noqa: BLE001 -- unreadable is unreadable, whatever the reason
            raise refuse(
                422, "We could not read that video. Please export it again as an MP4 and retry."
            ) from None
        # A second of grace: a "90 second" export is often 90.03.
        if info.duration > MAX_SOURCE_SECONDS + 1:
            raise refuse(
                422,
                f"That video is {info.duration:.0f} seconds long. The maximum is {MAX_SOURCE_SECONDS} seconds.",
            )
        if info.duration < MIN_AD_SECONDS - GRACE:
            raise refuse(
                422,
                f"That video is {info.duration:.0f} seconds long. The minimum is {MIN_AD_SECONDS:.0f} seconds.",
            )

        source_key = _key(user["id"], job_id, source.name)
        queued_state = {
            "stage": "queued",
            "detail": DETAIL["queued"],
            "source_s": round(info.duration, 1),
            "open": open_copy,
        }
        try:
            storage.put(source_key, source, file.content_type or "video/mp4")
            store.update_job(
                job_id,
                {"status": "queued", "source_key": source_key, "state": queued_state},
                attempts=3,
            )
        except Exception:  # noqa: BLE001 -- storage or database, the customer's answer is the same
            log.exception("could not store the upload for job %s", job_id)
            raise refuse(503, "That upload didn't go through. Please try again.") from None
    finally:
        with _live_lock:
            _uploading.discard(job_id)

    with _cache_lock:
        _accounts.pop(user["id"], None)
    _wake.set()

    row = {
        "id": job_id,
        "user_id": user["id"],
        "status": "queued",
        "file_name": file_name,
        "created_at": now_iso(),
        "state": queued_state,
    }
    return {
        **_present(row, {"hd": grant.get("hd", False)}, place=False),
        "tokens": grant.get("tokens"),
    }


class RefineRequest(BaseModel):
    intent: str = ""
    note: str = ""


def _as_made(row: dict, index: int, variation: dict) -> dict:
    """What one clip is right now, as a re-cut needs to know it: its name, its
    idea and the parts of the ad it shows. A version records its own parts. The
    first version of a job from before they did has them in the report."""
    versions = variation.get("versions") or []
    active = versions[min(max(int(variation.get("active", 0)), 0), len(versions) - 1)] if versions else {}
    reported = (((row.get("state") or {}).get("report") or {}).get("variations") or [])
    first = reported[index] if index < len(reported) else {}
    return {
        "strategy": variation.get("strategy", ""),
        "title": active.get("title") or first.get("title", ""),
        "logline": active.get("logline") or first.get("logline", ""),
        "reframe": first.get("reframe", "blur"),
        "picks": active.get("picks") or first.get("picks") or [],
    }


def _run_refine(row: dict, index: int, variation: dict, intent: str, note: str) -> None:
    job_id, user_id = row["id"], row["user_id"]
    n = len(variation["versions"]) + 1
    work = JOBS_DIR / f"{job_id}-recut-{index}-{n}"

    def settle(**patch) -> None:
        """Write this one variation back, leaving the other two alone."""
        try:
            store.set_variation(job_id, index, {**variation, **patch, "refining_since": None})
        except StoreError:
            log.exception("could not save the re-cut for job %s", job_id)

    try:
        with _refine_slots:
            work.mkdir(parents=True, exist_ok=True)
            suffix = Path(row.get("source_key") or "source.mp4").suffix or ".mp4"
            source = work / f"source{suffix}"
            storage.fetch(row["source_key"], source)
            outcome = pipeline_refine(
                source,
                work,
                _as_made(row, index, variation),
                [
                    _as_made(row, i, v)
                    for i, v in enumerate((row.get("state") or {}).get("variations") or [])
                    if v and i != index
                ],
                slot=index,
                intent=intent,
                note=note,
                version=n,
                opts=Options(
                    visual=True,
                    captions=bool((row.get("options") or {}).get("captions", False)),
                    watermark=None,
                ),
            )
            version = _store_version(
                user_id, job_id, outcome.clip, outcome.reasoning,
                n=n, instruction=note.strip() or intent or "changed",
            )
        versions = [*variation["versions"], version]
        settle(
            versions=versions,
            active=len(versions) - 1,
            refines_used=variation.get("refines_used", 0) + 1,
            status="ready",
            refine_error=None,
        )
    except Exception as e:  # noqa: BLE001 -- any failure is this re-cut's failure
        log.error("re-cut of job %s failed: %s\n%s", job_id, e, traceback.format_exc())
        settle(status="ready", refine_error="That re-cut didn't work. Please try again.")
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _variation_at(row: dict, state: dict | None, index: int) -> dict:
    slots = (state if state is not None else row.get("state") or {}).get("variations") or []
    if index < 0 or index >= len(slots):
        raise HTTPException(404, "No such variation")
    variation = slots[index]
    if variation is None:
        raise HTTPException(409, "That cut is still rendering")
    return variation


@app.post("/jobs/{job_id}/variations/{index}/refine")
def refine_variation(
    job_id: str, index: int, req: RefineRequest, user: dict = Depends(current_user)
) -> dict:
    account = _account(user["id"], fresh=True)
    if not account["hd"]:
        # The dashboard already hides this from Free. This is the lock.
        raise HTTPException(403, "Re-cuts are part of the paid plans.")

    row, state = _owned(job_id, user)
    if row.get("status") != "ready":
        raise HTTPException(409, "This job is still processing")
    variation = _variation_at(row, state, index)

    running = variation.get("status") == "refining"
    if running and _age_seconds(variation.get("refining_since")) <= REFINE_STALE_S:
        raise HTTPException(409, "Already re-cutting this one")
    if variation.get("refines_used", 0) >= MAX_REFINES:
        raise HTTPException(
            429, f"This variation has been re-cut {MAX_REFINES} times, the limit"
        )
    if req.intent and req.intent not in REFINE_INTENTS:
        raise HTTPException(400, f"Unknown intent {req.intent!r}")
    if not req.intent and not req.note.strip():
        raise HTTPException(400, "Say what to change")

    marked = {**variation, "status": "refining", "refine_error": None, "refining_since": now_iso()}
    try:
        store.set_variation(job_id, index, marked)
    except StoreError:
        log.exception("could not start a re-cut for job %s", job_id)
        raise HTTPException(503, "That re-cut didn't go through. Please try again.") from None

    threading.Thread(
        target=_run_refine,
        args=(row, index, variation, req.intent, req.note[:500]),
        daemon=True,
    ).start()

    slots = list((row.get("state") or {}).get("variations") or [])
    slots[index] = marked
    return _present(row, account, state={**(row.get("state") or {}), "variations": slots})


@app.post("/jobs/{job_id}/variations/{index}/version/{n}")
def set_active_version(
    job_id: str, index: int, n: int, user: dict = Depends(current_user)
) -> dict:
    """Switch which version of a variation is the live one."""
    row, state = _owned(job_id, user)
    if row.get("status") != "ready":
        raise HTTPException(409, "This job is still processing")
    variation = _variation_at(row, state, index)
    position = next(
        (i for i, v in enumerate(variation.get("versions", [])) if v.get("n") == n), None
    )
    if position is None:
        raise HTTPException(404, "No such version")

    picked = {**variation, "active": position}
    try:
        store.set_variation(job_id, index, picked)
    except StoreError:
        raise HTTPException(503, "We could not save that. Please try again.") from None

    slots = list((row.get("state") or {}).get("variations") or [])
    slots[index] = picked
    return _present(
        row, _account(user["id"]), state={**(row.get("state") or {}), "variations": slots}
    )


@app.post("/jobs/{job_id}/variations/{index}/open/{n}")
def open_version(
    job_id: str, index: int, n: int, user: dict = Depends(current_user)
) -> dict:
    """One version in the open format, for a browser that cannot play the MP4.

    Answers when it is ready, which the first time takes several seconds. The
    same plan rule as everywhere else: Free gets a copy of the low res,
    watermarked file.
    """
    row, state = _owned(job_id, user)
    variation = _variation_at(row, state, index)
    version = next((v for v in variation.get("versions", []) if v.get("n") == n), None)
    if version is None:
        raise HTTPException(404, "No such version")
    try:
        made = _open_copy(_watch_key(version, bool(_account(user["id"]).get("hd"))))
    except Exception:  # noqa: BLE001 -- storage or FFmpeg, the customer's answer is the same
        log.exception("could not make an open format copy for job %s", job_id)
        raise HTTPException(503, "We could not prepare that video. Please try again.") from None
    return {"url": storage.url(made)}


@app.get("/refine-options")
def refine_options() -> dict:
    """What the UI offers as quick actions. Served so the two can't drift."""
    return {"max_refines": MAX_REFINES, "intents": REFINE_INTENTS}


@app.get("/jobs/{job_id}")
def get_job(job_id: str, user: dict = Depends(current_user)) -> dict:
    row, state = _owned(job_id, user)
    return _present(row, _account(user["id"]), state=state)


@app.get("/jobs")
def list_jobs(user: dict = Depends(current_user)) -> list[dict]:
    """The caller's library, newest first.

    A failed job stays for a day, long enough to be seen and understood, and
    then stops being listed. It gave its token back when it failed, so there
    is nothing in it for the customer to return to.
    """
    try:
        rows = store.list_jobs(user["id"])
    except StoreError:
        log.exception("could not list jobs for %s", user["id"])
        raise HTTPException(503, "We could not load your library. Please try again.") from None

    account = _account(user["id"])
    out = []
    for row in rows:
        if row.get("status") == "failed" and _age_seconds(row.get("created_at")) > 86400:
            continue
        with _live_lock:
            live = _live.get(row["id"])
        out.append(_present(row, account, state=live.snapshot() if live else None))
    return out


@app.get("/health")
def health() -> JSONResponse:
    ok = bool(_READY) and all(_READY.values())
    with _live_lock:
        working = len(_live)
    return JSONResponse(
        {"ok": ok, "checks": _READY, "working": working, "slots": MAX_CONCURRENT_JOBS},
        status_code=200 if ok else 503,
    )


if DEV and isinstance(storage, LocalStorage):
    # A laptop only. On a server there is no folder of files to serve, and
    # this mount does not exist.
    app.mount(LocalStorage.MOUNT, StaticFiles(directory=str(storage.root)), name="files")
