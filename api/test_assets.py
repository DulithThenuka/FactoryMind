import sqlite3
import unittest
from . import test_api, assets, main, identity


class Registry(unittest.TestCase):
    setUp = test_api.Tests.setUp
    sign = test_api.Tests.sign
    data = dict(
        name="Compressor",
        manufacturer="Plant Works",
        model="X2",
        serial="comp-42",
        line_id=1,
    )

    def test_registry(self):
        c = self.client
        self.assertEqual(len(c.get("/api/assets").json()["machines"]), 50)
        self.assertEqual(
            c.post("/api/assets", json=dict(self.data, line_id=333)).status_code, 422
        )
        new = c.post("/api/assets", json=self.data).json()
        self.assertEqual(new["id"], 51)
        self.assertEqual(
            c.post("/api/assets", json=dict(self.data, serial="COMP-42")).status_code,
            409,
        )
        line = c.post("/api/lines", json={"name": "Utilities"}).json()["id"]
        self.assertEqual(
            c.post("/api/lines", json={"name": "utilities"}).status_code, 409
        )
        self.assertEqual(
            c.put(
                "/api/lines/" + str(line), json={"name": "Utilities East"}
            ).status_code,
            200,
        )
        edit = dict(self.data, line_id=line, revision=1)
        self.assertEqual(c.put("/api/assets/51", json=edit).json()["line_id"], line)
        self.assertEqual(c.put("/api/assets/51", json=edit).status_code, 409)
        self.assertEqual(
            c.post(
                "/api/assets/51/state",
                json=dict(state="Offline", reason="test", revision=2),
            ).status_code,
            409,
        )
        self.assertEqual(
            c.post(
                "/api/assets/51/state",
                json=dict(state="Active", reason="Commissioned", revision=2),
            ).status_code,
            200,
        )
        self.assertEqual(len(c.get("/api/floor").json()["machines"]), 50)

    def test_service(self):
        c = self.client
        c.post("/api/assets", json=self.data)
        job = dict(machine=51, due="2099-10-01", task="Routine service")
        state = dict(state="Retired", reason="End of use", revision=1)
        self.assertEqual(c.put("/api/orders", json=job).status_code, 200)
        self.assertEqual(c.post("/api/assets/51/state", json=state).status_code, 409)
        complete = dict(task=job["task"], due=job["due"], notes="New seal")
        self.assertEqual(
            c.post("/api/orders/51/complete", json=complete).status_code, 200
        )
        self.assertEqual(
            c.post("/api/orders/51/complete", json=complete).status_code, 409
        )
        self.assertEqual(c.post("/api/assets/51/state", json=state).status_code, 200)
        self.assertEqual(c.put("/api/orders", json=job).status_code, 422)
        h = c.get("/api/assets/51/history").json()
        self.assertIn("New seal", h[1]["detail"])
        self.assertEqual(len(h), 4)

    def test_twin(self):
        self.client.put("/api/assets/7", json=dict(self.data, revision=1))
        m = self.client.get("/api/floor").json()["machines"][6]
        self.assertEqual(m["name"], "Compressor")
        self.assertTrue(0 <= m["health"] <= 100)
        self.assertEqual(assets.health(55, 2), 100)
        self.assertEqual(assets.health(75, 4), 70)
        self.assertEqual(assets.health(85, 6), 35)

    def test_migrate_once(self):
        identity.database = main.db.parent / "old.sqlite"
        identity.initialize()
        with sqlite3.connect(main.db) as db:
            db.execute("CREATE TABLE jobs(machine INTEGER,due TEXT, task TEXT)")
            db.execute("INSERT INTO jobs VALUES (1,'2099-10-01','Check cooling')")
        assets.initialize(main.db)
        with identity.transaction() as q:
            self.assertEqual(assets.orders(q)[0]["machine"], 1)
            q("DELETE FROM fm_service")
        assets.initialize(main.db)
        with identity.transaction() as q:
            self.assertEqual(assets.orders(q), [])

    def test_viewer_history_and_access(self):
        c = self.client
        credentials = {"username": "reader", "password": "unit test password"}
        c.post("/api/auth/register", json=credentials)
        c.put("/api/admin/reader", json={"role": "Viewer", "state": "active"})
        c.put(
            "/api/orders",
            json={"machine": 1, "due": "2099-05-01", "task": "Check cooling"},
        )
        v = self.sign("reader")
        self.assertEqual(v.post("/api/assets", json=self.data).status_code, 403)
        self.assertEqual(
            v.post(
                "/api/orders/1/complete",
                json={"task": "Check cooling", "due": "2099-05-01", "notes": "done"},
            ).status_code,
            403,
        )
        self.assertEqual(v.get("/api/assets").json()["orders"], [])
        history = v.get("/api/assets/1/history").json()
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["actor"], "")
