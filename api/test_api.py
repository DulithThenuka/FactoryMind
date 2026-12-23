import unittest
import tempfile
from pathlib import Path
from fastapi.testclient import TestClient
from . import main, identity as iam


class Tests(unittest.TestCase):
    def setUp(self):
        # Never touch a developer's configured PostgreSQL database.
        for module in (main, iam):
            self.addCleanup(setattr, module, "DSN", module.DSN)
            module.DSN = None
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(setattr, main, "db", main.db)
        main.db = Path(tmp.name) / "test.db"
        self.addCleanup(setattr, iam, "database", iam.database)
        iam.database = Path(tmp.name) / "auth.sqlite"
        iam.bootstrap(iam.Credentials(username="chief", password="unit test password"))
        main.assets.initialize(main.db)
        self.client = self.sign("chief")

    def sign(self, name):
        c = TestClient(main.app, headers={"X-FactoryMind": "1"})
        r = c.post(
            "/api/auth/login", json={"username": name, "password": "unit test password"}
        )
        self.assertEqual(r.status_code, 200)
        c.headers["Authorization"] = "Bearer " + r.json()["access"]
        return c

    def test_anonymous(self):
        c = TestClient(main.app)
        for path in ["floor", "admin", "sessions"]:
            self.assertEqual(c.get("/api/" + path).status_code, 401)
        self.assertEqual(c.post("/api/auth/refresh").status_code, 403)
        self.assertEqual(
            c.post(
                "/api/auth/register",
                headers={"X-FactoryMind": "1"},
                json={
                    "role": "Super Admin",
                    "username": "abc",
                    "password": "unit test password",
                },
            ).status_code,
            422,
        )

    def test_admin_matrix_matches_role_enforcement(self):
        result = self.client.get("/api/admin")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["permissions"], iam.grants)

    def test_roles(self):
        cred = dict(username="tech", password="unit test password")
        c = self.client
        self.assertEqual(c.post("/api/auth/register", json=cred).status_code, 202)
        self.assertEqual(c.post("/api/auth/login", json=cred).status_code, 401)
        self.assertEqual(
            c.put(
                "/api/admin/chief", json=dict(role="Viewer", state="disabled")
            ).status_code,
            409,
        )
        for role in [
            "Viewer",
            "Operator",
            "Maintenance Engineer",
            "Factory Manager",
            "Super Admin",
        ]:
            self.assertEqual(
                c.put(
                    "/api/admin/tech", json=dict(role=role, state="active")
                ).status_code,
                200,
            )
            t = self.sign("tech")
            self.assertEqual(
                t.post("/api/lines", json={"name": role}).status_code,
                201 if role in ("Super Admin", "Factory Manager") else 403,
            )
            floor = t.get("/api/floor").json()
            self.assertEqual(
                bool(floor["report"]), role in ["Factory Manager", "Super Admin"]
            )
            self.assertEqual(bool(floor["machines"][0]["history"]), role != "Viewer")
            self.assertEqual(
                t.delete("/api/orders/7").status_code,
                403 if role in ["Viewer", "Operator"] else 200,
            )
            self.assertEqual(
                t.get("/api/admin").status_code, 200 if role == "Super Admin" else 403
            )
            self.assertEqual(c.delete("/api/admin/tech/sessions").status_code, 200)
            self.assertEqual(t.get("/api/sessions").status_code, 401)
        c.put("/api/admin/tech", json=dict(role="Viewer", state="disabled"))
        self.assertEqual(c.post("/api/auth/login", json=cred).status_code, 401)
        self.assertNotIn(cred["password"], c.get("/api/admin").text)

    def test_rotation_and_logout(self):
        c = self.client
        old = c.cookies.get("fm_refresh")
        self.assertEqual(c.post("/api/auth/refresh").status_code, 200)
        self.assertNotEqual(c.cookies.get("fm_refresh"), old)
        replay = TestClient(main.app, headers={"X-FactoryMind": "1"})
        replay.cookies.set("fm_refresh", old)
        self.assertEqual(replay.post("/api/auth/refresh").status_code, 401)
        c.post("/api/auth/logout")
        self.assertEqual(c.get("/api/floor").status_code, 401)

    def test_password(self):
        c = self.client
        other = self.sign("chief")
        self.assertEqual(len(c.get("/api/sessions").json()), 2)
        self.assertEqual(
            c.post(
                "/api/auth/password",
                json={
                    "current": "unit test password",
                    "password": "different test password",
                },
            ).status_code,
            200,
        )
        self.assertEqual(other.get("/api/floor").status_code, 401)
        self.assertEqual(c.post("/api/auth/refresh").status_code, 401)

    def test_revocation_and_session_ownership(self):
        c = self.client
        other = self.sign("chief")
        sessions = c.get("/api/sessions").json()
        for item in sessions:
            self.assertNotIn("digest", item)
        current_sid = iam.jwt.decode(
            other.headers["Authorization"].split()[1],
            iam.key,
            algorithms=["HS256"],
            audience="factorymind-web",
        )["sid"]
        self.assertEqual(c.delete("/api/sessions/" + current_sid).status_code, 200)
        self.assertEqual(other.get("/api/floor").status_code, 401)
        self.assertEqual(other.post("/api/auth/refresh").status_code, 401)
        self.assertEqual(c.get("/api/floor").status_code, 200)

    def test_admin_bootstrap_once(self):
        with self.assertRaises(ValueError):
            iam.bootstrap(
                iam.Credentials(username="another", password="unit test password")
            )
        with iam.transaction() as q:
            encoded = q("SELECT password_hash FROM fm_users").fetchone()[
                "password_hash"
            ]
        self.assertTrue(encoded.startswith("$argon2id$"))

    def test_floor(self):
        rows = self.client.get("/api/floor").json()["machines"]
        self.assertEqual(len(rows), 50)
        for row in rows:
            self.assertEqual(row["values"], row["history"][-1])
            self.assertTrue(0 <= row["risk"] <= 100)

    def test_limits(self):
        self.assertEqual(main.status(85, 0, 3), "Critical")
        self.assertEqual(main.status(70, 4, 3), "Warning")

    def test_orders(self):
        data = dict(machine=7, due="2099-10-01", task="Routine service")
        url = "/api/orders"
        self.assertEqual(self.client.put(url, json=data).json(), [data])
        self.assertEqual(
            self.client.put(url, json=dict(data, machine=51)).status_code, 422
        )
        self.assertEqual(self.client.delete(url + "/7").json(), [])
