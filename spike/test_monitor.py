"""Tests for monitor.py. Run from this folder: python -m unittest test_monitor

Nothing here touches the network: the store is a stand in and the email
sender is a list that collects what would have been sent.
"""

from __future__ import annotations

import threading
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import monitor
from monitor import Alerts, look, watch

NOW = datetime(2026, 12, 8, 3, 0, tzinfo=timezone.utc)
ALL_OK = {"database": True, "storage": True, "disk": True, "running": True}


class FakeStore:
    def __init__(self, failed=(0, ""), oldest=None):
        self.failed = failed
        self.oldest = oldest
        self.asked = 0

    def failures_since(self, since):
        self.asked += 1
        self.since = since
        return self.failed

    def oldest_waiting(self):
        self.asked += 1
        return self.oldest


def look_at(store, checks=ALL_OK):
    return look(store, checks, now=NOW, failures_per_hour=3, wait_minutes=15)


class LookTests(unittest.TestCase):
    def test_all_well_finds_nothing(self):
        self.assertEqual(look_at(FakeStore()), {})

    def test_failing_checks_are_named(self):
        found = look_at(FakeStore(), {**ALL_OK, "storage": False, "running": False})
        self.assertIn("Cloudflare R2", found["health:storage"])
        self.assertIn("not taking uploads", found["health:running"])

    def test_database_down_skips_the_queries(self):
        store = FakeStore(failed=(9, "boom"))
        found = look_at(store, {**ALL_OK, "database": False})
        self.assertEqual(list(found), ["health:database"])
        self.assertEqual(store.asked, 0)

    def test_failures_count_from_one_hour_back(self):
        store = FakeStore(failed=(3, "TwelveLabs timed out"))
        found = look_at(store)
        self.assertEqual(store.since, (NOW - timedelta(hours=1)).isoformat())
        self.assertIn("3 uploads failed in the last hour", found["failures"])
        self.assertIn("TwelveLabs timed out", found["failures"])

    def test_two_failures_are_not_an_alert(self):
        self.assertEqual(look_at(FakeStore(failed=(2, "x"))), {})

    def test_database_unreadable_is_not_an_alert_here(self):
        # None means the query itself failed; the database check reports that.
        self.assertEqual(look_at(FakeStore(failed=None)), {})

    def test_long_wait_in_line(self):
        oldest = (NOW - timedelta(minutes=22)).isoformat().replace("+00:00", "Z")
        found = look_at(FakeStore(oldest=oldest))
        self.assertIn("waited 22 minutes", found["waiting"])

    def test_short_wait_is_fine(self):
        oldest = (NOW - timedelta(minutes=4)).isoformat()
        self.assertEqual(look_at(FakeStore(oldest=oldest)), {})

    def test_unreadable_timestamp_is_ignored(self):
        self.assertEqual(look_at(FakeStore(oldest="not a time")), {})


class Clock:
    def __init__(self):
        self.t = NOW.timestamp()

    def __call__(self):
        return self.t


def alerts_with(sent, clock, send=True):
    return Alerts(
        (lambda s, t: sent.append((s, t))) if send else None,
        repeat_s=3600,
        admin_url="https://admultiply.io/admin",
        where="test-worker",
        clock=clock,
    )


class AlertTests(unittest.TestCase):
    def setUp(self):
        self.sent = []
        self.clock = Clock()
        self.alerts = alerts_with(self.sent, self.clock)

    def test_quiet_when_nothing_is_wrong(self):
        self.assertIsNone(self.alerts.update({}))
        self.assertEqual(self.sent, [])

    def test_new_problem_is_emailed_once_then_repeated_after_an_hour(self):
        problem = {"failures": "3 uploads failed in the last hour."}
        self.alerts.update(problem)
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0][0], "AdMultiply needs a look: 3 uploads failed in the last hour.")
        self.assertIn("https://admultiply.io/admin", self.sent[0][1])

        self.clock.t += 300
        self.alerts.update({"failures": "4 uploads failed in the last hour."})
        self.assertEqual(len(self.sent), 1)

        self.clock.t += 3600
        self.alerts.update(problem)
        self.assertEqual(len(self.sent), 2)

    def test_second_problem_sends_the_whole_picture(self):
        self.alerts.update({"failures": "A."})
        self.clock.t += 300
        self.alerts.update({"failures": "A.", "waiting": "B."})
        subject, text = self.sent[-1]
        self.assertEqual(subject, "AdMultiply needs a look: 2 problems")
        self.assertIn("A.", text)
        self.assertIn("B.", text)

    def test_clearing_is_emailed(self):
        self.alerts.update({"health:storage": "Storage is down."})
        self.clock.t += 300
        self.alerts.update({})
        subject, text = self.sent[-1]
        self.assertEqual(subject, "AdMultiply: all clear")
        self.assertIn("Cleared since the last email", text)
        self.assertIn("Storage is down.", text)
        self.clock.t += 300
        self.assertIsNone(self.alerts.update({}))

    def test_without_an_address_it_still_decides_but_sends_nothing(self):
        alerts = alerts_with(self.sent, self.clock, send=False)
        self.assertIsNotNone(alerts.update({"waiting": "Long wait."}))
        self.assertEqual(self.sent, [])

    def test_a_failed_email_does_not_stop_anything(self):
        def broken(subject, text):
            raise RuntimeError("resend is down")

        alerts = Alerts(broken, repeat_s=3600, admin_url="a", where="w", clock=self.clock)
        with self.assertLogs("admultiply.monitor", level="ERROR"):
            self.assertIsNotNone(alerts.update({"waiting": "Long wait."}))

    def test_no_dashes_in_what_is_sent(self):
        self.alerts.update({"health:storage": monitor.CHECK_WORDS["storage"], "failures": "x"})
        for words in monitor.CHECK_WORDS.values():
            self.assertNotRegex(words, "[\u2013\u2014]")
        self.assertNotRegex(self.sent[-1][1], "[\u2013\u2014]")


class ResendTests(unittest.TestCase):
    def test_request_shape(self):
        with mock.patch.object(monitor, "post_json") as post:
            monitor.resend("re_test", ["a@example.com"], "AdMultiply alerts <noreply@admultiply.io>")(
                "Subject", "Body"
            )
        url, headers, payload = post.call_args.args
        self.assertEqual(url, "https://api.resend.com/emails")
        self.assertEqual(headers["Authorization"], "Bearer re_test")
        self.assertIn("User-Agent", headers)
        self.assertEqual(payload["to"], ["a@example.com"])
        self.assertEqual(payload["subject"], "Subject")
        self.assertEqual(payload["text"], "Body")


class WatchTests(unittest.TestCase):
    def test_a_broken_look_is_logged_and_watching_goes_on(self):
        stop = threading.Event()
        calls = []

        def measure():
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("first look breaks")
            stop.set()
            return ALL_OK

        alerts = Alerts(None, repeat_s=3600, admin_url="a", where="w")
        with self.assertLogs("admultiply.monitor", level="ERROR"):
            watch(FakeStore(), measure, alerts, every_s=0, stop=stop,
                  failures_per_hour=3, wait_minutes=15)
        self.assertEqual(len(calls), 2)


if __name__ == "__main__":
    unittest.main()
