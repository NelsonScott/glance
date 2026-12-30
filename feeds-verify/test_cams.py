"""Which cameras /cams hands out. No network: the two checks that ask YouTube are replaced.

    feeds-verify/.venv/bin/python -m unittest feeds-verify/test_cams.py
"""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import providers as P

UTC = dt.timezone.utc


class Cams(unittest.TestCase):
    def setUp(self):
        self.live, self.blank = P._cam_live, P._cam_blank
        self.down, self.dark = set(), set()
        P._cam_live = lambda vid: vid not in self.down
        P._cam_blank = lambda vid: vid in self.dark

    def tearDown(self):
        P._cam_live, P._cam_blank = self.live, self.blank

    def labels(self, when):
        return [c["label"] + " / " + c["sub"] for c in P.cams(when)["cams"]]

    def ids(self, name):
        return {c["id"] for c in P.CAMS if c["label"] == name}

    def test_a_nature_cam_outside_its_hours_is_never_shown(self):
        # 16:55 UTC is 1:55 AM in Japan; only Etosha and Grand Teton are in their hours, and Grand Teton is down
        self.down = self.ids("Grand Teton")
        got = self.labels(dt.datetime(2026, 12, 30, 16, 55, tzinfo=UTC))
        self.assertFalse([x for x in got if "Kamikochi" in x or "Mount Fuji" in x], got)
        self.assertIn("Etosha waterhole / Okaukuejo · Namibia", got)
        self.assertIn("Forest waterfall / Recorded loop", got)

    def test_in_its_hours_it_is_shown(self):
        got = self.labels(dt.datetime(2026, 12, 30, 1, 0, tzinfo=UTC))      # 10 AM in Japan
        self.assertTrue([x for x in got if "Kamikochi" in x or "Mount Fuji" in x], got)

    def test_a_live_cam_with_an_empty_picture_is_left_out_and_named(self):
        self.dark = self.ids("Etosha waterhole") | self.ids("NYC Harbor")
        out = P.cams(dt.datetime(2026, 12, 30, 16, 55, tzinfo=UTC))
        got = [c["label"] for c in out["cams"]]
        self.assertNotIn("Etosha waterhole", got)
        self.assertNotIn("NYC Harbor", got)
        self.assertIn("Shinjuku", got)
        self.assertEqual(sorted(out["dark"]), ["Etosha waterhole", "NYC Harbor"])

    def test_the_recorded_loop_is_not_asked_for_a_live_picture(self):
        asked = []
        P._cam_blank = lambda vid: asked.append(vid) or False
        P.cams(dt.datetime(2026, 12, 30, 16, 55, tzinfo=UTC))
        self.assertFalse(self.ids("Forest waterfall") & set(asked))

    def test_a_picture_that_could_not_be_read_keeps_the_camera(self):
        P._cam_blank = lambda vid: None
        got = [c["label"] for c in P.cams(dt.datetime(2026, 12, 30, 16, 55, tzinfo=UTC))["cams"]]
        self.assertIn("Etosha waterhole", got)


class BlankPicture(unittest.TestCase):
    def test_by_size(self):
        class R:
            def __init__(self, n, code=200, head=b"\xff\xd8"): self.status_code, self.content = code, head + b"x" * n
        real = P.requests.get
        try:
            P.requests.get = lambda *a, **k: R(1675)
            self.assertIs(P._cam_blank("x"), True)
            P.requests.get = lambda *a, **k: R(23000)
            self.assertIs(P._cam_blank("x"), False)
            P.requests.get = lambda *a, **k: R(1000, code=404)
            self.assertIsNone(P._cam_blank("x"))
            P.requests.get = lambda *a, **k: R(1000, head=b"<h")
            self.assertIsNone(P._cam_blank("x"))
            def boom(*a, **k): raise OSError("no network")
            P.requests.get = boom
            self.assertIsNone(P._cam_blank("x"))
        finally:
            P.requests.get = real


if __name__ == "__main__":
    unittest.main()
