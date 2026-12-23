"""Local identity service. Refresh tokens are opaque and stored only as digests."""

import hashlib
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

import jwt
import psycopg
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg.rows import dict_row
from pydantic import BaseModel, ConfigDict, Field

from .telemetry import DSN

router = APIRouter(prefix="/api")
database = Path(__file__).resolve().parents[1] / "identity.sqlite"
hasher = PasswordHasher()
dummy = hasher.hash(secrets.token_urlsafe())
key = secrets.token_bytes(32)
secure = os.getenv("FM_HTTPS") == "1"
bearer = HTTPBearer(auto_error=False)
Role = Literal[
    "Super Admin", "Factory Manager", "Maintenance Engineer", "Operator", "Viewer"
]
grants = {
    "Super Admin": ["floor", "monitor", "orders", "analytics", "assets", "admin"],
    "Factory Manager": ["floor", "monitor", "orders", "analytics", "assets"],
    "Maintenance Engineer": ["floor", "monitor", "orders"],
    "Operator": ["floor", "monitor"],
    "Viewer": ["floor"],
}
schema = [
    "CREATE TABLE IF NOT EXISTS fm_users (username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, role TEXT NOT NULL, state TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS fm_sessions (sid TEXT PRIMARY KEY, username TEXT REFERENCES fm_users(username), digest TEXT UNIQUE, expires BIGINT, agent TEXT, created BIGINT)",
    "CREATE TABLE IF NOT EXISTS fm_audit (id TEXT PRIMARY KEY, stamp BIGINT, actor TEXT, action TEXT, target TEXT)",
    "CREATE INDEX IF NOT EXISTS fm_recent ON fm_audit(stamp)",
]


def now():
    return int(time.time())


@contextmanager
def transaction():
    if DSN:
        db = psycopg.connect(DSN, row_factory=dict_row, connect_timeout=4)
    else:
        db = sqlite3.connect(database, timeout=10)
        db.row_factory = sqlite3.Row
    try:

        def query(sql, *params):
            return db.execute(sql.replace("?", "%s") if DSN else sql, params)

        with db:
            yield query
    finally:
        db.close()


def initialize():
    with transaction() as q:
        for sql in schema:
            q(sql)


def record(q, actor, action, target=""):
    q(
        "INSERT INTO fm_audit VALUES (?,?,?,?,?)",
        secrets.token_hex(12),
        time.time_ns(),
        actor,
        action,
        target,
    )


def audit(user, action, target):
    with transaction() as q:
        record(q, user["username"], action, target)


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(pattern=r"^[a-zA-Z0-9._-]{3,40}$")
    password: str = Field(min_length=12, max_length=128)


class Change(BaseModel):
    current: str = Field(max_length=128)
    password: str = Field(min_length=12, max_length=128)


class Permission(BaseModel):
    role: Role
    state: Literal["active", "disabled"]


def bootstrap(data):
    initialize()
    name = data.username.lower()
    with transaction() as q:
        if DSN:
            q("LOCK TABLE fm_users IN EXCLUSIVE MODE")
        else:
            q("BEGIN IMMEDIATE")
        if q("SELECT 1 FROM fm_users WHERE role='Super Admin'").fetchone():
            raise ValueError("An administrator already exists.")
        if q("SELECT 1 FROM fm_users WHERE username=?", name).fetchone():
            raise ValueError("Username already registered. Choose a different name.")
        q(
            "INSERT INTO fm_users VALUES (?,?,'Super Admin','active')",
            name,
            hasher.hash(data.password),
        )
        record(q, name, "Administrator created")


def matches(encoded, password):
    try:
        return hasher.verify(encoded, password)
    except VerifyMismatchError:
        return False


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def limit(q, action, maximum):
    if (
        q(
            "SELECT count(*) AS n FROM fm_audit WHERE stamp>? AND action=?",
            time.time_ns() - 60_000_000_000,
            action,
        ).fetchone()["n"]
        >= maximum
    ):
        raise HTTPException(429, "Too many attempts. Wait one minute.")


@router.post("/auth/register", status_code=202)
def register(data: Credentials):
    name = data.username.lower()
    with transaction() as q:
        limit(q, "Registration requested", 15)
        if not q("SELECT 1 FROM fm_users WHERE role='Super Admin'").fetchone():
            raise HTTPException(
                409, "Create the first administrator in the terminal first."
            )
        q(
            "INSERT INTO fm_users VALUES (?,?,'Viewer','pending') ON CONFLICT DO NOTHING",
            name,
            hasher.hash(data.password),
        )
        record(q, name, "Registration requested")
    return {"message": "If eligible, your request is awaiting administrator approval."}


def issue(response, row, token):
    user = {k: row[k] for k in ("username", "role", "sid")}
    user["permissions"] = grants[user["role"]]
    access = jwt.encode(
        {
            "sub": user["username"],
            "sid": row["sid"],
            "iss": "factorymind",
            "aud": "factorymind-web",
            "iat": now(),
            "exp": min(now() + 600, row["expires"]),
        },
        key,
        algorithm="HS256",
    )
    response.set_cookie(
        "fm_refresh",
        token,
        httponly=True,
        secure=secure,
        samesite="strict",
        path="/api/auth",
        max_age=row["expires"] - now(),
    )
    return {"access": access, "user": user}


@router.post("/auth/login")
def login(data: Credentials, request: Request, response: Response):
    name = data.username.lower()
    with transaction() as q:
        limit(q, "Sign-in failed", 20)
        user = q(
            "SELECT * FROM fm_users WHERE username=?" + (" FOR UPDATE" if DSN else ""),
            name,
        ).fetchone()
        if (
            matches(user["password_hash"] if user else dummy, data.password)
            and user
            and user["state"] == "active"
        ):
            token = secrets.token_urlsafe(40)
            sid = secrets.token_hex(16)
            expires = now() + 7 * 86400
            q(
                "DELETE FROM fm_sessions WHERE expires<=? OR digest=?",
                now(),
                digest(request.cookies.get("fm_refresh", "")),
            )
            q(
                "INSERT INTO fm_sessions VALUES (?,?,?,?,?,?)",
                sid,
                name,
                digest(token),
                expires,
                request.headers.get("user-agent", "Browser")[:160],
                now(),
            )
            record(q, name, "Signed in")
            return issue(response, dict(user) | dict(sid=sid, expires=expires), token)
        record(q, name, "Sign-in failed")
    raise HTTPException(401, "Check your credentials and account approval.")


@router.post("/auth/refresh")
def refresh(request: Request, response: Response):
    old = digest(request.cookies.get("fm_refresh", ""))
    token = secrets.token_urlsafe(40)
    with transaction() as q:
        row = q(
            "SELECT s.*, u.role FROM fm_sessions s JOIN fm_users u ON s.username=u.username WHERE digest=? AND expires>? AND state='active'",
            old,
            now(),
        ).fetchone()
        if (
            not row
            or not q(
                "UPDATE fm_sessions SET digest=? WHERE sid=? AND digest=?",
                digest(token),
                row["sid"],
                old,
            ).rowcount
        ):
            raise HTTPException(401, "Sign in again.")
        return issue(response, row, token)


def current(auth: HTTPAuthorizationCredentials | None = Depends(bearer)):
    try:
        claims = jwt.decode(
            auth.credentials if auth else "",
            key,
            algorithms=["HS256"],
            issuer="factorymind",
            audience="factorymind-web",
            options={"require": ["exp", "iat", "sub", "sid"]},
        )
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Sign in again.")
    with transaction() as q:
        row = q(
            "SELECT s.sid, u.username, u.role FROM fm_sessions s JOIN fm_users u ON u.username=s.username WHERE sid=? AND u.username=? AND expires>? AND state='active'",
            claims["sid"],
            claims["sub"],
            now(),
        ).fetchone()
        if not row:
            raise HTTPException(401, "Session ended.")
        return dict(row)


def require(permission):
    def check(user=Depends(current)):
        if permission not in grants[user["role"]]:
            raise HTTPException(403, "Permission denied.")
        return user

    return check


@router.post("/auth/logout")
def logout(request: Request, response: Response):
    with transaction() as q:
        row = q(
            "DELETE FROM fm_sessions WHERE digest=? RETURNING username",
            digest(request.cookies.get("fm_refresh", "")),
        ).fetchone()
        if row:
            record(q, row["username"], "Signed out")
    response.delete_cookie("fm_refresh", path="/api/auth")
    return {"ok": True}


@router.get("/sessions")
def sessions(user=Depends(current)):
    with transaction() as q:
        return [
            dict(r)
            for r in q(
                "SELECT sid,agent,created,expires FROM fm_sessions WHERE username=? AND expires>? ORDER BY created DESC",
                user["username"],
                now(),
            ).fetchall()
        ]


@router.delete("/sessions/{sid}")
def revoke(sid: str, user=Depends(current)):
    with transaction() as q:
        if not q(
            "DELETE FROM fm_sessions WHERE username=? AND sid=?", user["username"], sid
        ).rowcount:
            raise HTTPException(404, "Session not found.")
        record(q, user["username"], "Session revoked")
    return {"ok": True}


@router.post("/auth/password")
def change(data: Change, response: Response, user=Depends(current)):
    name = user["username"]
    with transaction() as q:
        limit(q, "Password check failed", 10)
        row = q("SELECT password_hash FROM fm_users WHERE username=?", name).fetchone()
        if matches(row["password_hash"], data.current):
            if data.current == data.password:
                raise HTTPException(422, "Choose a different password.")
            q(
                "UPDATE fm_users SET password_hash=? WHERE username=?",
                hasher.hash(data.password),
                name,
            )
            q("DELETE FROM fm_sessions WHERE username=?", name)
            record(q, name, "Password changed")
            response.delete_cookie("fm_refresh", path="/api/auth")
            return {"ok": True}
        record(q, name, "Password check failed")
    raise HTTPException(400, "Current password is incorrect.")


@router.get("/admin")
def admin(user=Depends(require("admin"))):
    with transaction() as q:
        users = q(
            "SELECT u.username,role,state,count(s.sid) AS sessions FROM fm_users u LEFT JOIN fm_sessions s ON u.username=s.username AND s.expires>? GROUP BY u.username,role,state ORDER BY state DESC,u.username",
            now(),
        ).fetchall()
        events = q(
            "SELECT stamp,actor,action,target FROM fm_audit ORDER BY stamp DESC LIMIT 100"
        ).fetchall()
        return {
            "permissions": grants,
            "users": [dict(r) for r in users],
            "events": [dict(r) | {"stamp": r["stamp"] // 1000000} for r in events],
        }


@router.put("/admin/{name}")
def manage(name: str, update: Permission, user=Depends(require("admin"))):
    if name == user["username"]:
        raise HTTPException(409, "You cannot change your own access.")
    with transaction() as q:
        if DSN:
            q("LOCK TABLE fm_users IN EXCLUSIVE MODE")
        else:
            q("BEGIN IMMEDIATE")
        if not q(
            "SELECT 1 FROM fm_users WHERE username=? AND role='Super Admin' AND state='active'",
            user["username"],
        ).fetchone():
            raise HTTPException(403)
        if not q(
            "UPDATE fm_users SET role=?,state=? WHERE username=?",
            update.role,
            update.state,
            name,
        ).rowcount:
            raise HTTPException(404)
        q("DELETE FROM fm_sessions WHERE username=?", name)
        record(q, user["username"], f"Access: {update.role} / {update.state}", name)
    return {"ok": True}


@router.delete("/admin/{name}/sessions")
def end_all(name: str, user=Depends(require("admin"))):
    with transaction() as q:
        q("DELETE FROM fm_sessions WHERE username=?", name)
        record(q, user["username"], "All sessions revoked", name)
    return {"ok": True}


if __name__ == "__main__":
    from getpass import getpass
    from pydantic import ValidationError

    username = input("First administrator username: ").strip()
    password = getpass("Password (12-128 characters): ")
    if password != getpass("Confirm password: "):
        raise SystemExit("Passwords differ.")
    try:
        bootstrap(Credentials(username=username, password=password))
    except ValidationError:
        raise SystemExit(
            "Use 3-40 letters, numbers, dots, dashes or underscores and a 12-128 character password."
        )
    except ValueError as e:
        raise SystemExit(str(e))
    print(
        "Administrator created. Sign in with the username and password you just entered."
    )
