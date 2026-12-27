import unittest
import numpy as np
from . import lab, test_api


class Research(unittest.TestCase):
    setUp = test_api.Tests.setUp
    sign = test_api.Tests.sign

    def test_permissions(self):
        c = self.client
        c.post(
            "/api/auth/register",
            json=dict(username="tech", password="unit test password"),
        )
        for role, expected in [("Viewer", 403), ("Factory Manager", 200)]:
            c.put("/api/admin/tech", json=dict(role=role, state="active"))
            t = self.sign("tech")
            self.assertEqual(t.get("/api/lab").status_code, expected)
            self.assertEqual(t.post("/api/lab", json={"seed": 9}).status_code, 403)

    def test_versions(self):
        c = self.client
        self.assertEqual(c.get("/api/lab/42").status_code, 404)
        result = c.post("/api/lab", json={"seed": 42})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(c.post("/api/lab", json={"seed": 42}).status_code, 409)
        self.assertEqual(result.json(), c.get("/api/lab/42").json())
        for source, n in [("twin", 5760), ("rig", 2205)]:
            self.assertEqual(
                len(c.get("/api/lab/42/csv/" + source).text.splitlines()), n + 1
            )
            report = result.json()[source]
            self.assertEqual(len(report["scores"]), 3)
            for score in report["scores"]:
                self.assertEqual(np.sum(score["matrix"]), report["test"])
                self.assertTrue(0 <= score["auc"] <= 1)
        for model in range(3):
            p = c.post(
                "/api/lab/42/probe", json=dict(values=[81, 5, 12], model=model)
            ).json()
            self.assertAlmostEqual(p["base"] + sum(p["phi"]), p["risk"])
            self.assertTrue(4 <= p["hours"] <= 96)
        self.assertEqual(
            c.post("/api/lab/42/probe", json=dict(values=[1], model=0)).status_code, 422
        )

    def test_unit_split(self):
        x, y, test, units, rul = lab.dataset(11, "twin")
        self.assertFalse(set(units[test]) & set(units[~test]))
        self.assertEqual(x.shape, (5760, 3))
        np.testing.assert_array_equal(y, rul <= 24)

    def test_early_detection(self):
        _, y, test, _, rul = lab.dataset(1, "twin")
        p = y[test].copy()
        p[:24] = 0
        p[0] = 1
        score = lab.evaluate(y[test], p, rul[test])
        self.assertEqual(score["early"], 59)
        self.assertEqual(score["matrix"][0][1], 1)
        self.assertAlmostEqual(score["lead"], 59 * 24 / 60)
