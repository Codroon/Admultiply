"""Accounts and jobs: who is asking, what they are allowed, what is in line.

The pipeline used to keep its jobs in a dictionary in memory and trust the
browser about everything else: who the customer was (nobody was asked), which
plan they were on (the browser said whether to watermark), and whether a token
had been spent (the browser did that separately, or did not). All of it now
comes from Supabase, with the service key, and the browser is asked only who
it is.

Two implementations of the same methods:

    SupabaseStore  production. Plain HTTPS to Supabase's REST and auth APIs,
                   over the standard library like the rest of this folder.
    LocalStore     one pretend customer, in memory. PIPELINE_DEV=1 only, so
                   the pipeline can be run on a laptop with no accounts.

The rules themselves (one token per upload, a refund exactly once, the oldest
waiting job first, abandoned work put back in line) are database functions in
supabase/migrations/0002_launch.sql. This file only calls them, which is what
keeps them true when more than one copy of the pipeline is running.
"""

from __future__ import annotations

import copy
import json
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote


class StoreError(RuntimeError):
    """Supabase said no. `code` is the database's own error code when it
    gave one, which is how a refusal is told apart from a fault."""

    def __init__(self, status: int, code: str, message: str) -> None:
        self.status = status
        self.code = code
        super().__init__(f"{status} {code}: {message}")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# Read once and reused: what each plan allows changes with a migration, not
# while the server is running.
PLANS_FALLBACK = {
    "free": {"hd": False, "monthly_tokens": 3},
}


class SupabaseStore:
    def __init__(self, url: str, service_key: str, anon_key: str = "") -> None:
        self.url = url.rstrip("/")
        self._service = service_key
        self._anon = anon_key or service_key
        self._plans: dict[str, dict] = {}
        self._plans_at = 0.0

    # ------------------------------------------------------------- transport

    def _call(
        self,
        method: str,
        path: str,
        *,
        body: Any = None,
        headers: dict[str, str] | None = None,
        as_user: str | None = None,
        timeout: int = 20,
        attempts: int = 1,
    ) -> tuple[Any, dict[str, str]]:
        """One request. Returns the parsed body and the response headers.

        `attempts` above one is only for calls that are safe to repeat. A
        connection that drops after the server acted would otherwise spend a
        token twice or hand the same job to two workers.
        """
        data = json.dumps(body).encode("utf-8") if body is not None else None
        merged = {
            "apikey": self._anon if as_user else self._service,
            "Authorization": f"Bearer {as_user or self._service}",
            "Accept": "application/json",
        }
        if data is not None:
            merged["Content-Type"] = "application/json"
        merged.update(headers or {})

        last: Exception | None = None
        for attempt in range(attempts):
            req = urllib.request.Request(self.url + path, data=data, headers=merged, method=method)
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read().decode("utf-8", "replace")
                    return (json.loads(raw) if raw.strip() else None), dict(resp.headers)
            except urllib.error.HTTPError as e:
                raw = e.read().decode("utf-8", "replace")
                if e.code in (502, 503, 504) and attempt < attempts - 1:
                    time.sleep(0.5 * (attempt + 1))
                    last = e
                    continue
                code, message = "", raw[:300]
                try:
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict):
                        code = str(parsed.get("code") or parsed.get("error_code") or "")
                        message = str(parsed.get("message") or parsed.get("msg") or message)
                except json.JSONDecodeError:
                    pass
                raise StoreError(e.code, code, message) from None
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                last = e
                if attempt < attempts - 1:
                    time.sleep(0.5 * (attempt + 1))
                    continue
                raise StoreError(0, "unreachable", str(e)) from None
        raise StoreError(0, "unreachable", str(last))

    def _rpc(self, name: str, args: dict, *, attempts: int = 1) -> Any:
        data, _ = self._call("POST", f"/rest/v1/rpc/{name}", body=args, attempts=attempts)
        return data

    # ------------------------------------------------------------------ who

    def user_for_token(self, token: str) -> dict | None:
        """The account a browser's access token belongs to, or None.

        Asked of Supabase rather than worked out here from the token's
        signature. It costs a round trip, which the API caches for a minute,
        and in return it is right however the project signs its tokens and it
        knows about a session that was ended early.
        """
        try:
            data, _ = self._call("GET", "/auth/v1/user", as_user=token, timeout=10, attempts=2)
        except StoreError as e:
            if e.status in (400, 401, 403, 404):
                return None
            raise
        if not isinstance(data, dict) or not data.get("id"):
            return None
        return {"id": data["id"], "email": data.get("email") or ""}

    def plans(self) -> dict[str, dict]:
        if self._plans and time.time() - self._plans_at < 300:
            return self._plans
        try:
            rows, _ = self._call(
                "GET", "/rest/v1/plans?select=id,hd,monthly_tokens", attempts=2
            )
            self._plans = {r["id"]: r for r in rows or []}
            self._plans_at = time.time()
        except StoreError:
            if not self._plans:
                return PLANS_FALLBACK
        return self._plans

    def account(self, user_id: str) -> dict:
        """Plan and balance. An account that cannot be read is treated as
        Free: failing closed, so a fault never hands out paid features."""
        rows, _ = self._call(
            "GET",
            f"/rest/v1/profiles?id=eq.{quote(user_id)}&select=plan,tokens",
            attempts=2,
        )
        row = (rows or [{}])[0]
        plan = row.get("plan") or "free"
        return {
            "plan": plan,
            "hd": bool(self.plans().get(plan, {}).get("hd", False)),
            "tokens": int(row.get("tokens") or 0),
        }

    # ----------------------------------------------------------------- jobs

    def reserve_job(
        self,
        user_id: str,
        job_id: str,
        file_name: str,
        captions: bool,
        *,
        max_active: int,
        max_per_hour: int,
    ) -> dict:
        return self._rpc(
            "reserve_job",
            {
                "p_user": user_id,
                "p_id": job_id,
                "p_file_name": file_name,
                "p_captions": captions,
                "p_max_active": max_active,
                "p_max_per_hour": max_per_hour,
            },
        )

    def fail_job(self, job_id: str, error: str) -> None:
        # Safe to repeat: the function refunds a job once and only once.
        self._rpc("fail_job", {"p_id": job_id, "p_error": error}, attempts=3)

    def claim_job(self, worker: str) -> dict | None:
        rows = self._rpc("claim_job", {"p_worker": worker})
        return rows[0] if rows else None

    def recover_jobs(self, *, stale_seconds: int, upload_seconds: int, max_attempts: int) -> int:
        return int(
            self._rpc(
                "recover_jobs",
                {
                    "p_stale_seconds": stale_seconds,
                    "p_upload_seconds": upload_seconds,
                    "p_max_attempts": max_attempts,
                },
            )
            or 0
        )

    def get_job(self, job_id: str) -> dict | None:
        rows, _ = self._call(
            "GET", f"/rest/v1/jobs?id=eq.{quote(job_id)}&select=*", attempts=2
        )
        return rows[0] if rows else None

    def list_jobs(self, user_id: str, *, limit: int = 100) -> list[dict]:
        rows, _ = self._call(
            "GET",
            f"/rest/v1/jobs?user_id=eq.{quote(user_id)}&select=*"
            f"&order=created_at.desc&limit={limit}",
            attempts=2,
        )
        return rows or []

    def update_job(self, job_id: str, patch: dict, *, attempts: int = 2) -> None:
        self._call(
            "PATCH",
            f"/rest/v1/jobs?id=eq.{quote(job_id)}",
            body={**patch, "updated_at": now_iso()},
            headers={"Prefer": "return=minimal"},
            attempts=attempts,
        )

    def set_variation(self, job_id: str, index: int, variation: dict) -> None:
        self._rpc(
            "set_job_variation",
            {"p_id": job_id, "p_index": index, "p_variation": variation},
            attempts=3,
        )

    def heartbeat(self, job_ids: list[str]) -> None:
        if not job_ids:
            return
        # Job ids are letters, digits, hyphens and underscores only, so they
        # go into the list as they are.
        inside = ",".join(job_ids)
        self._call(
            "PATCH",
            f"/rest/v1/jobs?id=in.({inside})",
            body={"heartbeat_at": now_iso()},
            headers={"Prefer": "return=minimal"},
        )

    def ahead_of(self, created_at: str) -> int | None:
        """How many waiting jobs are in front of one created at this time."""
        try:
            _, headers = self._call(
                "GET",
                f"/rest/v1/jobs?status=eq.queued&created_at=lt.{quote(created_at)}&select=id",
                headers={"Prefer": "count=exact", "Range-Unit": "items", "Range": "0-0"},
                timeout=5,
            )
        except StoreError:
            return None
        total = (headers.get("Content-Range") or headers.get("content-range") or "").rpartition("/")[2]
        return int(total) if total.isdigit() else None

    # ------------------------------------------------------------ watching

    def failures_since(self, since: str) -> tuple[int, str] | None:
        """How many jobs failed since then, and what the latest one said.
        None when the database could not be asked."""
        try:
            data, headers = self._call(
                "GET",
                f"/rest/v1/jobs?status=eq.failed&finished_at=gte.{quote(since)}"
                "&select=error:state->>error&order=finished_at.desc&limit=1",
                headers={"Prefer": "count=exact"},
                timeout=8,
            )
        except StoreError:
            return None
        rows = data or []
        total = (headers.get("Content-Range") or headers.get("content-range") or "").rpartition("/")[2]
        latest = str((rows[0].get("error") if rows else "") or "")
        return (int(total) if total.isdigit() else len(rows)), latest

    def oldest_waiting(self) -> str | None:
        """When the job at the front of the line was created, or None if the
        line is empty or the database could not be asked."""
        try:
            data, _ = self._call(
                "GET",
                "/rest/v1/jobs?status=eq.queued&select=created_at&order=created_at.asc&limit=1",
                timeout=8,
            )
        except StoreError:
            return None
        return data[0]["created_at"] if data else None

    def check(self) -> bool:
        """True when the database has the tables this version needs."""
        try:
            self._call("GET", "/rest/v1/jobs?select=id&limit=1", timeout=8)
            self._call("GET", "/rest/v1/plans?select=id&limit=1", timeout=8)
            return True
        except StoreError:
            return False


class LocalStore:
    """One customer, in memory. Development only."""

    USER = {"id": "dev-user", "email": "dev@localhost"}

    def __init__(self, *, plan: str = "free", tokens: int = 50) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, dict] = {}
        self._plan = plan
        self._tokens = tokens
        self._table = {
            "free": {"hd": False, "monthly_tokens": 3},
            "plus": {"hd": True, "monthly_tokens": 5},
            "starter": {"hd": True, "monthly_tokens": 10},
            "creator": {"hd": True, "monthly_tokens": 25},
            "pro": {"hd": True, "monthly_tokens": 50},
            "business": {"hd": True, "monthly_tokens": 80},
        }

    def user_for_token(self, token: str) -> dict | None:  # noqa: ARG002
        return dict(self.USER)

    def plans(self) -> dict[str, dict]:
        return self._table

    def account(self, user_id: str) -> dict:  # noqa: ARG002
        with self._lock:
            return {
                "plan": self._plan,
                "hd": self._table.get(self._plan, {}).get("hd", False),
                "tokens": self._tokens,
            }

    def set_plan(self, plan: str) -> None:
        with self._lock:
            self._plan = plan

    def reserve_job(
        self,
        user_id: str,
        job_id: str,
        file_name: str,
        captions: bool,
        *,
        max_active: int,
        max_per_hour: int,
    ) -> dict:
        with self._lock:
            hd = self._table.get(self._plan, {}).get("hd", False)
            if job_id in self._jobs:
                raise StoreError(409, "23505", "duplicate job")
            active = sum(
                1 for j in self._jobs.values()
                if j["status"] in ("uploading", "queued", "processing")
            )
            if active >= max_active:
                raise StoreError(400, "P0003", "too many jobs in flight")
            recent = sum(1 for j in self._jobs.values() if time.time() - j["_made"] < 3600)
            if recent >= max_per_hour:
                raise StoreError(400, "P0004", "service is busy")
            if self._tokens <= 0:
                raise StoreError(400, "P0001", "no tokens remaining")
            self._tokens -= 1
            options = {"captions": bool(captions) and hd}
            self._jobs[job_id] = {
                "id": job_id,
                "user_id": user_id,
                "status": "uploading",
                "file_name": file_name,
                "source_key": None,
                "options": options,
                "state": {"stage": "queued", "detail": "Uploading your video…"},
                "attempts": 0,
                "worker": None,
                "heartbeat_at": now_iso(),
                "token_refunded": False,
                "created_at": now_iso(),
                "updated_at": now_iso(),
                "finished_at": None,
                "_made": time.time(),
                "_beat": time.time(),
            }
            return {"tokens": self._tokens, "plan": self._plan, "hd": hd, "options": options}

    def fail_job(self, job_id: str, error: str) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job or job["status"] == "ready":
                return
            job["status"] = "failed"
            job["state"] = {**job["state"], "stage": "failed", "detail": "", "error": error}
            job["worker"] = None
            job["finished_at"] = job["finished_at"] or now_iso()
            if not job["token_refunded"]:
                job["token_refunded"] = True
                self._tokens += 1

    def claim_job(self, worker: str) -> dict | None:
        with self._lock:
            waiting = sorted(
                (j for j in self._jobs.values() if j["status"] == "queued"),
                key=lambda j: j["_made"],
            )
            if not waiting:
                return None
            job = waiting[0]
            job.update(status="processing", worker=worker, attempts=job["attempts"] + 1)
            job["_beat"] = time.time()
            return copy.deepcopy(job)

    def recover_jobs(self, *, stale_seconds: int, upload_seconds: int, max_attempts: int) -> int:
        touched = 0
        overdue: list[tuple[str, str]] = []
        with self._lock:
            now = time.time()
            for job in self._jobs.values():
                if job["status"] == "processing" and now - job["_beat"] > stale_seconds:
                    if job["attempts"] < max_attempts:
                        job.update(
                            status="queued",
                            worker=None,
                            state={"stage": "queued", "detail": "Waiting for a worker…"},
                        )
                    else:
                        overdue.append((job["id"], "We could not finish this video. Your token has been returned. Please upload it again."))
                    touched += 1
                elif job["status"] == "uploading" and now - job["_beat"] > upload_seconds:
                    overdue.append((job["id"], "That upload did not finish. Your token has been returned. Please try again."))
                    touched += 1
        for job_id, why in overdue:
            self.fail_job(job_id, why)
        return touched

    def get_job(self, job_id: str) -> dict | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return copy.deepcopy(job) if job else None

    def list_jobs(self, user_id: str, *, limit: int = 100) -> list[dict]:
        with self._lock:
            rows = [j for j in self._jobs.values() if j["user_id"] == user_id]
            rows.sort(key=lambda j: -j["_made"])
            return copy.deepcopy(rows[:limit])

    def update_job(self, job_id: str, patch: dict, *, attempts: int = 2) -> None:  # noqa: ARG002
        with self._lock:
            job = self._jobs.get(job_id)
            if job:
                job.update(copy.deepcopy(patch))
                job["updated_at"] = now_iso()

    def set_variation(self, job_id: str, index: int, variation: dict) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            slots = job["state"].setdefault("variations", [])
            while len(slots) <= index:
                slots.append(None)
            slots[index] = copy.deepcopy(variation)

    def heartbeat(self, job_ids: list[str]) -> None:
        with self._lock:
            for job_id in job_ids:
                if job_id in self._jobs:
                    self._jobs[job_id]["_beat"] = time.time()

    def ahead_of(self, created_at: str) -> int | None:
        with self._lock:
            return sum(
                1 for j in self._jobs.values()
                if j["status"] == "queued" and j["created_at"] < created_at
            )

    def failures_since(self, since: str) -> tuple[int, str] | None:
        with self._lock:
            failed = sorted(
                (j for j in self._jobs.values()
                 if j["status"] == "failed" and (j.get("finished_at") or "") >= since),
                key=lambda j: j.get("finished_at") or "",
                reverse=True,
            )
        latest = str(failed[0]["state"].get("error") or "") if failed else ""
        return len(failed), latest

    def oldest_waiting(self) -> str | None:
        with self._lock:
            waiting = sorted(j["created_at"] for j in self._jobs.values() if j["status"] == "queued")
        return waiting[0] if waiting else None

    def check(self) -> bool:
        return True
